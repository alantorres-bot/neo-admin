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
import { SeletorBaixaBoleto } from "./seletor";

export const metadata: Metadata = { title: "Solicitar baixa de boleto à AKF" };

const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";

export default async function PaginaBaixarBoleto({ searchParams }: PageProps<"/financeiro/akf/baixar-boleto">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro", "operador")) notFound();

  const unidadePedida = primeiro((await searchParams).unidade);
  const unidade: Unidade | null = unidadePedida === "matriz" || unidadePedida === "contagem" ? unidadePedida : null;
  const supabase = await criarClienteServidor();
  const hoje = hojeEmCuiaba();
  // Só vencidos: o banco (akf_criar_baixa_boleto) recusa título a vencer.
  const titulos = (await lerTitulosNaAkf(supabase, unidade, "boleto")).filter((t) => t.vencimento < hoje);
  const href = (u: Unidade | null) => `${ROTA_AKF}/baixar-boleto${u ? `?unidade=${u}` : ""}`;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}><ArrowLeft /> Comunicações</Button>
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Solicitar baixa de boleto à AKF</h1>
        <p className="text-sm text-muted-foreground">
          Para título vencido que o cliente não pagou e que vai a cartório: a AKF baixa o boleto antes, para ele não ser pago depois do envio. Só títulos
          vencidos que estão na AKF (inteiros ou a parte antecipada). Uma unidade por solicitação. Aqui só nasce o pedido à AKF: o título não muda no Neo
          Admin nem no Consistem, e o envio a cartório continua sendo feito por fora, depois que a AKF confirmar a baixa.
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
        ? <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhum título vencido na AKF.</p>
        : <SeletorBaixaBoleto key={`${unidade}-${titulos.length}`} titulos={titulos} hoje={hoje} />}
    </div>
  );
}
