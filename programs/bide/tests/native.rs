//! Integration tests for the Bide program.
//!
//! These run the program (the compiled bide.so when BPF_OUT_DIR is set,
//! natively otherwise) inside solana-program-test,
//! against the real SPL Token program, with a USDC mint placed at the mainnet
//! USDC address and a clock we can move forward. Run with `cargo test`.

#![allow(deprecated, clippy::missing_transmute_annotations)]

use anchor_lang::{error::ERROR_CODE_OFFSET, AccountDeserialize, InstructionData, ToAccountMetas};
use anchor_lang::system_program;
use bide::{BideError, BideStatus, Wait, MAX_DEPOSIT, USDC_MINT};
use solana_program_option::COption;
use solana_program_pack::Pack;
use solana_program_test::{processor, BanksClientError, ProgramTest, ProgramTestContext};
use solana_sdk::{
    account::Account,
    account_info::AccountInfo,
    clock::Clock,
    entrypoint::ProgramResult,
    instruction::{AccountMeta, Instruction, InstructionError},
    pubkey::Pubkey,
    signature::Keypair,
    signer::Signer,

    transaction::{Transaction, TransactionError},
};
use spl_token_interface::state::{Account as TokenAccount, AccountState, Mint};

const TOKEN_ACCOUNT_RENT: u64 = 2_039_280;
const MINT_RENT: u64 = 1_461_600;
const START_USDC: u64 = 100_000_000; // 100 USDC
const ONE_HOUR: i64 = 3600;

/// Anchor's entry has tighter lifetimes than the test harness expects.
fn process(program_id: &Pubkey, accounts: &[AccountInfo], data: &[u8]) -> ProgramResult {
    unsafe {
        bide::entry(
            std::mem::transmute(program_id),
            std::mem::transmute(accounts),
            std::mem::transmute(data),
        )
    }
}

fn mint_account(mint_authority: Pubkey) -> Account {
    let mut data = vec![0u8; Mint::LEN];
    Mint {
        mint_authority: COption::Some(mint_authority),
        supply: 1_000_000_000_000,
        decimals: 6,
        is_initialized: true,
        freeze_authority: COption::None,
    }
    .pack_into_slice(&mut data);
    Account {
        lamports: MINT_RENT,
        data,
        owner: spl_token_interface::ID,
        executable: false,
        rent_epoch: 0,
    }
}

fn token_account(mint: Pubkey, owner: Pubkey, amount: u64) -> Account {
    let mut data = vec![0u8; TokenAccount::LEN];
    TokenAccount {
        mint,
        owner,
        amount,
        delegate: COption::None,
        state: AccountState::Initialized,
        is_native: COption::None,
        delegated_amount: 0,
        close_authority: COption::None,
    }
    .pack_into_slice(&mut data);
    Account {
        lamports: TOKEN_ACCOUNT_RENT,
        data,
        owner: spl_token_interface::ID,
        executable: false,
        rent_epoch: 0,
    }
}

fn wallet() -> Account {
    Account {
        lamports: 10_000_000_000,
        data: vec![],
        owner: system_program::ID,
        executable: false,
        rent_epoch: 0,
    }
}

struct User {
    kp: Keypair,
    usdc: Pubkey,
}

struct Env {
    ctx: ProgramTestContext,
    alice: User,
    mallory: User,
    fake_mint: Pubkey,
    alice_fake: Pubkey,
}

async fn setup() -> Env {
    // With BPF_OUT_DIR set (e.g. target/deploy), load the compiled bide.so and
    // run the real on-chain bytecode. Otherwise run the program natively.
    let mut pt = if std::env::var("BPF_OUT_DIR").is_ok() {
        let mut pt = ProgramTest::new("bide", bide::ID, None);
        pt.prefer_bpf(true);
        pt
    } else {
        let mut pt = ProgramTest::new("bide", bide::ID, processor!(process));
        pt.prefer_bpf(false);
        pt
    };

    let mint_auth = Pubkey::new_unique();
    pt.add_account(USDC_MINT, mint_account(mint_auth));
    let fake_mint = Pubkey::new_unique();
    pt.add_account(fake_mint, mint_account(mint_auth));

    let alice = Keypair::new();
    let mallory = Keypair::new();
    let alice_usdc = Pubkey::new_unique();
    let mallory_usdc = Pubkey::new_unique();
    let alice_fake = Pubkey::new_unique();
    pt.add_account(alice.pubkey(), wallet());
    pt.add_account(mallory.pubkey(), wallet());
    pt.add_account(alice_usdc, token_account(USDC_MINT, alice.pubkey(), START_USDC));
    pt.add_account(mallory_usdc, token_account(USDC_MINT, mallory.pubkey(), START_USDC));
    pt.add_account(alice_fake, token_account(fake_mint, alice.pubkey(), START_USDC));

    let ctx = pt.start_with_context().await;
    Env {
        ctx,
        alice: User { kp: alice, usdc: alice_usdc },
        mallory: User { kp: mallory, usdc: mallory_usdc },
        fake_mint,
        alice_fake,
    }
}

fn bide_pda(owner: &Pubkey, id: u64) -> Pubkey {
    Pubkey::find_program_address(&[b"bide", owner.as_ref(), &id.to_le_bytes()], &bide::ID).0
}

fn vault_pda(bide: &Pubkey) -> Pubkey {
    Pubkey::find_program_address(&[b"vault", bide.as_ref()], &bide::ID).0
}

/// Any non-USDC mint the user wants to buy. The program only records it.
fn target() -> Pubkey {
    Pubkey::new_unique()
}

async fn send(env: &mut Env, ix: Instruction, signer: &Keypair) -> Result<(), BanksClientError> {
    let blockhash = env.ctx.get_new_latest_blockhash().await.unwrap();
    let tx = Transaction::new_signed_with_payer(&[ix], Some(&signer.pubkey()), &[signer], blockhash);
    env.ctx.banks_client.process_transaction(tx).await
}

#[allow(clippy::too_many_arguments)]
fn create_ix(
    owner: &Pubkey,
    owner_usdc: Pubkey,
    usdc_mint: Pubkey,
    id: u64,
    amount: u64,
    wait: Wait,
    strict: bool,
    target_mint: Pubkey,
) -> Instruction {
    let bide = bide_pda(owner, id);
    Instruction {
        program_id: bide::ID,
        accounts: bide::accounts::CreateBide {
            owner: *owner,
            usdc_mint,
            owner_usdc,
            bide,
            vault: vault_pda(&bide),
            token_program: spl_token_interface::ID,
            system_program: system_program::ID,
        }
        .to_account_metas(None),
        data: bide::instruction::CreateBide {
            bide_id: id,
            amount,
            wait,
            strict,
            target_mint,
        }
        .data(),
    }
}

fn settle_accounts(signer: &Pubkey, owner_usdc: Pubkey, bide: Pubkey) -> Vec<AccountMeta> {
    bide::accounts::SettleBide {
        owner: *signer,
        usdc_mint: USDC_MINT,
        owner_usdc,
        bide,
        vault: vault_pda(&bide),
        token_program: spl_token_interface::ID,
    }
    .to_account_metas(None)
}

fn release_ix(signer: &Pubkey, owner_usdc: Pubkey, bide: Pubkey) -> Instruction {
    Instruction {
        program_id: bide::ID,
        accounts: settle_accounts(signer, owner_usdc, bide),
        data: bide::instruction::Release {}.data(),
    }
}

fn cancel_ix(signer: &Pubkey, owner_usdc: Pubkey, bide: Pubkey) -> Instruction {
    Instruction {
        program_id: bide::ID,
        accounts: settle_accounts(signer, owner_usdc, bide),
        data: bide::instruction::Cancel {}.data(),
    }
}

fn extend_ix(signer: &Pubkey, bide: Pubkey, wait: Wait) -> Instruction {
    Instruction {
        program_id: bide::ID,
        accounts: bide::accounts::ExtendBide { owner: *signer, bide }.to_account_metas(None),
        data: bide::instruction::Extend { wait }.data(),
    }
}

async fn usdc_balance(env: &mut Env, account: Pubkey) -> u64 {
    let acc = env.ctx.banks_client.get_account(account).await.unwrap().unwrap();
    TokenAccount::unpack(&acc.data).unwrap().amount
}

async fn exists(env: &mut Env, account: Pubkey) -> bool {
    env.ctx.banks_client.get_account(account).await.unwrap().is_some()
}

async fn read_bide(env: &mut Env, bide: Pubkey) -> bide::Bide {
    let acc = env.ctx.banks_client.get_account(bide).await.unwrap().unwrap();
    bide::Bide::try_deserialize(&mut acc.data.as_slice()).unwrap()
}

async fn advance(env: &mut Env, seconds: i64) {
    let mut clock: Clock = env.ctx.banks_client.get_sysvar().await.unwrap();
    clock.unix_timestamp += seconds;
    env.ctx.set_sysvar(&clock);
}

fn custom_code(err: BanksClientError) -> u32 {
    match err.unwrap() {
        TransactionError::InstructionError(_, InstructionError::Custom(code)) => code,
        other => panic!("expected a custom program error, got {other:?}"),
    }
}

fn bide_err(e: BideError) -> u32 {
    ERROR_CODE_OFFSET + e as u32
}

/// Creates a bide for alice and returns its PDA.
async fn alice_bide(env: &mut Env, id: u64, amount: u64, wait: Wait, strict: bool) -> Pubkey {
    let owner = env.alice.kp.pubkey();
    let ix = create_ix(&owner, env.alice.usdc, USDC_MINT, id, amount, wait, strict, target());
    let kp = env.alice.kp.insecure_clone();
    send(env, ix, &kp).await.unwrap();
    bide_pda(&owner, id)
}

// ---------------------------------------------------------------- create

#[tokio::test]
async fn create_moves_usdc_into_vault() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 10_000_000, Wait::SixHours, false).await;

    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, 10_000_000);
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC - 10_000_000);

    let state = read_bide(&mut env, bide).await;
    assert_eq!(state.owner, env.alice.kp.pubkey());
    assert_eq!(state.amount, 10_000_000);
    assert_eq!(state.unlock_at - state.created_at, 6 * ONE_HOUR);
    assert_eq!(state.status, BideStatus::Active);
    assert!(!state.strict);
}

#[tokio::test]
async fn create_allows_exactly_the_cap() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, MAX_DEPOSIT, Wait::OneHour, false).await;
    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, MAX_DEPOSIT);
}

#[tokio::test]
async fn create_over_cap_fails() {
    let mut env = setup().await;
    let owner = env.alice.kp.pubkey();
    let ix = create_ix(&owner, env.alice.usdc, USDC_MINT, 1, MAX_DEPOSIT + 1, Wait::OneHour, false, target());
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::OverCap));
}

#[tokio::test]
async fn create_zero_fails() {
    let mut env = setup().await;
    let owner = env.alice.kp.pubkey();
    let ix = create_ix(&owner, env.alice.usdc, USDC_MINT, 1, 0, Wait::OneHour, false, target());
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::ZeroAmount));
}

#[tokio::test]
async fn create_with_usdc_as_target_fails() {
    let mut env = setup().await;
    let owner = env.alice.kp.pubkey();
    let ix = create_ix(&owner, env.alice.usdc, USDC_MINT, 1, 1_000_000, Wait::OneHour, false, USDC_MINT);
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::TargetIsUsdc));
}

#[tokio::test]
async fn create_with_non_usdc_mint_fails() {
    let mut env = setup().await;
    let owner = env.alice.kp.pubkey();
    let (fake_mint, alice_fake) = (env.fake_mint, env.alice_fake);
    let ix = create_ix(&owner, alice_fake, fake_mint, 1, 1_000_000, Wait::OneHour, false, target());
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::WrongMint));
    assert_eq!(usdc_balance(&mut env, alice_fake).await, START_USDC);
}

// ---------------------------------------------------------------- release

#[tokio::test]
async fn early_release_fails() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 5_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR - 60).await;
    let ix = release_ix(&env.alice.kp.pubkey(), env.alice.usdc, bide);
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::StillWaiting));
}

#[tokio::test]
async fn release_after_wait_returns_usdc_and_closes() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 5_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR).await;
    let ix = release_ix(&env.alice.kp.pubkey(), env.alice.usdc, bide);
    let kp = env.alice.kp.insecure_clone();
    send(&mut env, ix, &kp).await.unwrap();

    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC);
    assert!(!exists(&mut env, bide).await, "bide account should be closed");
    assert!(!exists(&mut env, vault_pda(&bide)).await, "vault should be closed");
}

#[tokio::test]
async fn double_release_fails() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 5_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR).await;
    let kp = env.alice.kp.insecure_clone();
    let ix = release_ix(&kp.pubkey(), env.alice.usdc, bide);
    send(&mut env, ix.clone(), &kp).await.unwrap();
    assert!(send(&mut env, ix, &kp).await.is_err());
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC);
}

#[tokio::test]
async fn wrong_signer_cannot_release() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 5_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR).await;
    // Mallory signs and points the payout at her own USDC account.
    let ix = release_ix(&env.mallory.kp.pubkey(), env.mallory.usdc, bide);
    let kp = env.mallory.kp.insecure_clone();
    assert!(send(&mut env, ix, &kp).await.is_err());
    let mallory_usdc = env.mallory.usdc;
    assert_eq!(usdc_balance(&mut env, mallory_usdc).await, START_USDC);
    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, 5_000_000);
}

#[tokio::test]
async fn owner_cannot_send_payout_to_someone_else() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 5_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR).await;
    // Alice signs, but the destination is Mallory's account.
    let ix = release_ix(&env.alice.kp.pubkey(), env.mallory.usdc, bide);
    let kp = env.alice.kp.insecure_clone();
    assert!(send(&mut env, ix, &kp).await.is_err());
    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, 5_000_000);
}

// ---------------------------------------------------------------- cancel

#[tokio::test]
async fn cancel_works_any_time_when_not_strict() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 7_000_000, Wait::OneDay, false).await;
    let ix = cancel_ix(&env.alice.kp.pubkey(), env.alice.usdc, bide);
    let kp = env.alice.kp.insecure_clone();
    send(&mut env, ix, &kp).await.unwrap();
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC);
    assert!(!exists(&mut env, bide).await);
}

#[tokio::test]
async fn strict_cancel_blocked_until_wait_ends() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 7_000_000, Wait::OneHour, true).await;
    let kp = env.alice.kp.insecure_clone();
    let ix = cancel_ix(&kp.pubkey(), env.alice.usdc, bide);

    let err = send(&mut env, ix.clone(), &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::StrictLocked));

    advance(&mut env, ONE_HOUR).await;
    send(&mut env, ix, &kp).await.unwrap();
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC);
}

#[tokio::test]
async fn wrong_signer_cannot_cancel() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 7_000_000, Wait::OneHour, false).await;
    let ix = cancel_ix(&env.mallory.kp.pubkey(), env.mallory.usdc, bide);
    let kp = env.mallory.kp.insecure_clone();
    assert!(send(&mut env, ix, &kp).await.is_err());
    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, 7_000_000);
}

// ---------------------------------------------------------------- extend

#[tokio::test]
async fn extend_before_wait_ends_fails() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 3_000_000, Wait::OneHour, false).await;
    let ix = extend_ix(&env.alice.kp.pubkey(), bide, Wait::SixHours);
    let kp = env.alice.kp.insecure_clone();
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::StillWaiting));
}

#[tokio::test]
async fn extend_keeps_usdc_and_sets_new_unlock() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 3_000_000, Wait::OneHour, true).await;
    advance(&mut env, ONE_HOUR).await;
    let kp = env.alice.kp.insecure_clone();
    send(&mut env, extend_ix(&kp.pubkey(), bide, Wait::SixHours), &kp).await.unwrap();

    let clock: Clock = env.ctx.banks_client.get_sysvar().await.unwrap();
    let state = read_bide(&mut env, bide).await;
    assert_eq!(state.unlock_at, clock.unix_timestamp + 6 * ONE_HOUR);
    assert_eq!(state.extend_count, 1);
    assert_eq!(state.status, BideStatus::Extended);
    assert_eq!(usdc_balance(&mut env, vault_pda(&bide)).await, 3_000_000);

    // Strict still holds for the new wait.
    let ix = cancel_ix(&kp.pubkey(), env.alice.usdc, bide);
    let err = send(&mut env, ix, &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::StrictLocked));
}

#[tokio::test]
async fn extend_is_capped_at_three() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 3_000_000, Wait::OneHour, false).await;
    let kp = env.alice.kp.insecure_clone();
    for _ in 0..3 {
        advance(&mut env, ONE_HOUR).await;
        send(&mut env, extend_ix(&kp.pubkey(), bide, Wait::OneHour), &kp).await.unwrap();
    }
    advance(&mut env, ONE_HOUR).await;
    let err = send(&mut env, extend_ix(&kp.pubkey(), bide, Wait::OneHour), &kp).await.unwrap_err();
    assert_eq!(custom_code(err), bide_err(BideError::TooManyExtends));

    // The money can still come out.
    let ix = release_ix(&kp.pubkey(), env.alice.usdc, bide);
    send(&mut env, ix, &kp).await.unwrap();
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC);
}

#[tokio::test]
async fn wrong_signer_cannot_extend() {
    let mut env = setup().await;
    let bide = alice_bide(&mut env, 1, 3_000_000, Wait::OneHour, false).await;
    advance(&mut env, ONE_HOUR).await;
    let ix = extend_ix(&env.mallory.kp.pubkey(), bide, Wait::OneDay);
    let kp = env.mallory.kp.insecure_clone();
    assert!(send(&mut env, ix, &kp).await.is_err());
}

// ---------------------------------------------------------------- several bides

#[tokio::test]
async fn one_user_can_hold_several_bides() {
    let mut env = setup().await;
    let a = alice_bide(&mut env, 1, 2_000_000, Wait::OneHour, false).await;
    let b = alice_bide(&mut env, 2, 4_000_000, Wait::OneDay, true).await;
    assert_ne!(a, b);
    let alice_usdc = env.alice.usdc;
    assert_eq!(usdc_balance(&mut env, alice_usdc).await, START_USDC - 6_000_000);
}
