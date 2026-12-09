import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ROTULO_UNIDADE, type Unidade } from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { hojeEmCuiaba } from "@/lib/nucleo/fila";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { lerTitulosNaAkf } from "../comunicacoes/dados";
import { SeletorProrrogacao } from "./seletor";

export const metadata: Metadata = { title: "Solicitar prorrogação à AKF" };

const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PaginaProrrogar({ searchParams }: PageProps<"/financeiro/akf/prorrogar">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro", "operador")) notFound();

  const unidadePedida = primeiro((await searchParams).unidade);
  const unidade: Unidade | null = unidadePedida === "matriz" || unidadePedida === "contagem" ? unidadePedida : null;
  const supabase = await criarClienteServidor();
  const titulos = await lerTitulosNaAkf(supabase, unidade, "prorrogacao");
  const href = (u: Unidade | null) => `${ROTA_AKF}/prorrogar${u ? `?unidade=${u}` : ""}`;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}><ArrowLeft /> Comunicações</Button>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Solicitar prorrogação à AKF</h1>
        <p className="text-sm text-muted-foreground">
          Só títulos que estão na AKF (inteiros ou a parte antecipada). Marque, informe o novo vencimento (um para todos ou por título) e o motivo. Uma
          unidade por solicitação. O e-mail pede a confirmação e os eventuais encargos: o Neo Admin não calcula custas. O vencimento no Neo Admin só muda
          quando o Consistem for atualizado.
        </p>
      </div>
      <nav aria-label="Unidade" className="flex flex-wrap gap-px overflow-hidden rounded-[3px] border border-grade bg-grade sm:w-fit">
        {([null, "matriz", "contagem"] as (Unidade | null)[]).map((u) => (
          <Link key={u ?? "todas"} href={href(u)} aria-current={u === unidade ? "page" : undefined} className={`min-w-44 px-4 py-2 text-[13px] ${u === unidade ? "border-b-2 border-marca bg-white font-bold" : "bg-cabecalho hover:bg-white"}`}>
            {u ? ROTULO_UNIDADE[u] : "Todas as unidades"}
          </Link>
        ))}
      </nav>
      {titulos.length === 0
        ? <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum título na AKF.</p>
        : <SeletorProrrogacao key={`${unidade}-${titulos.length}`} titulos={titulos} hoje={hojeEmCuiaba()} />}
    </div>
  );
}
