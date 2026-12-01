import { redirect } from "next/navigation";

// A página da solicitação virou a da operação na Central de Comunicações (0190).
export default async function PaginaSolicitacao({ params }: PageProps<"/financeiro/akf/solicitacoes/[id]">) {
  const { id } = await params;
  redirect(`/financeiro/akf/comunicacoes/${encodeURIComponent(id)}`);
}
