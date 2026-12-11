import { Attribution } from "@/components/Bits";
import HistoryView from "@/components/HistoryView";

export const metadata = { title: "History · Bide" };

export default async function HistoryPage({ searchParams }: { searchParams: Promise<{ wallet?: string }> }) {
  const { wallet } = await searchParams;
  return (
    <div className="stack">
      <HistoryView wallet={typeof wallet === "string" ? wallet : null} />
      <Attribution />
    </div>
  );
}
