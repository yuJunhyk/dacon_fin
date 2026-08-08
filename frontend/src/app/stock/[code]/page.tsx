// 진단 대시보드 라우트 — params/searchParams를 서버에서 풀어 클라이언트 대시보드에 전달
import { StockDashboard } from "@/components/stock/StockDashboard";

export default async function StockPage(props: PageProps<"/stock/[code]">) {
  const { code } = await props.params;
  const sp = await props.searchParams;
  const raw = sp.as_of;
  const asOf = (Array.isArray(raw) ? raw[0] : raw) || "latest";
  return <StockDashboard code={code} asOf={asOf} />;
}
