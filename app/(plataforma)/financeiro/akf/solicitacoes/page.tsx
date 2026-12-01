import { redirect } from "next/navigation";

// A lista de solicitações virou a Central de Comunicações (0190).
export default function PaginaSolicitacoes() {
  redirect("/financeiro/akf/comunicacoes?tipo=antecipacao");
}
