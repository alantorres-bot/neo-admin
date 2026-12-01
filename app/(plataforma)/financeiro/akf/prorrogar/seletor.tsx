"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow, useLinhasVisiveis } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { diasProrrogados, ROTULO_UNIDADE, type Unidade } from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { criarProrrogacao } from "../comunicacoes/acoes";

export type TituloNaAkf = {
  /** tituloId|parteId: uma linha por título inteiro ou parte antecipada. */
  chave: string;
  tituloId: string;
  parteId: string | null;
  documento: string;
  cliente: string;
  clienteId: string;
  unidade: Unidade;
  vencimento: string;
  valorCentavos: number;
  /** Já numa prorrogação aberta. */
  aberta: { id: string; numero: number } | null;
};

type Marcacao = { vencimentoNovo: string; justificativa: string };

/** Erro do novo vencimento de uma linha (as mesmas regras do banco, para avisar antes). */
function erroDoVencimento(t: TituloNaAkf, novo: string, hoje: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(novo)) return "informe o novo vencimento";
  if (novo <= t.vencimento) return "deve ser depois do vencimento atual";
  if (novo < hoje) return "não pode ser anterior a hoje";
  if (diasProrrogados(t.vencimento, novo) > 365 * 3 + 1) return "passa de 3 anos";
  return null;
}

export function SeletorProrrogacao({ titulos, hoje }: { titulos: TituloNaAkf[]; hoje: string }) {
  const router = useRouter();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [marcacoes, setMarcacoes] = useState<Map<string, Marcacao>>(new Map());
  const [paraTodos, setParaTodos] = useState("");
  const [filtro, setFiltro] = useState("");
  const [dialogo, setDialogo] = useState(false);
  const { visivel, aoFiltrar } = useLinhasVisiveis();

  const marcacaoDe = (c: string): Marcacao => marcacoes.get(c) ?? { vencimentoNovo: "", justificativa: "" };
  const alterar = (c: string, m: Partial<Marcacao>) => setMarcacoes((a) => new Map(a).set(c, { ...marcacaoDe(c), ...m }));
  const alternar = (cs: string[]) => setMarcadas((a) => {
    const n = new Set(a);
    const todas = cs.every((c) => n.has(c));
    for (const c of cs) if (todas) n.delete(c); else n.add(c);
    return n;
  });

  const termo = filtro.trim().toLowerCase();
  const visiveis = titulos.filter((t) => !termo || t.cliente.toLowerCase().includes(termo) || t.documento.toLowerCase().includes(termo));
  const selecionaveis = visiveis.filter((t) => !t.aberta && visivel(t.chave));
  const selecionados = titulos.filter((t) => marcadas.has(t.chave));
  const novoDe = (t: TituloNaAkf) => marcacaoDe(t.chave).vencimentoNovo || paraTodos;
  const erros = selecionados.map((t) => ({ t, erro: erroDoVencimento(t, novoDe(t), hoje) })).filter((e) => e.erro);
  const unidades = new Set(selecionados.map((t) => t.unidade));
  const total = selecionados.reduce((s, t) => s + t.valorCentavos, 0);
  const bloqueio = erros.length > 0 ? `${erros[0].t.documento}: ${erros[0].erro}` : unidades.size > 1 ? "Uma prorrogação por unidade: separe Matriz e Filial Contagem." : null;

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[3px] border border-grade bg-marca-clara px-3 py-2 text-sm shadow-sm">
        <strong className="tabular-nums">{marcadas.size} {marcadas.size === 1 ? "marcado" : "marcados"} · {formatarMoeda(total)}</strong>
        <label className="flex items-center gap-1 text-[13px]">
          Novo vencimento para todos
          <Input type="date" value={paraTodos} onChange={(e) => setParaTodos(e.target.value)} className="h-7 w-40 bg-white" />
        </label>
        <label className="flex items-center gap-1 text-[13px]">
          Filtrar
          <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Cliente ou documento" aria-label="Filtrar por cliente ou documento" className="h-7 w-52 bg-white" />
        </label>
        <span className="ml-auto flex items-center gap-2">
          {marcadas.size > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setMarcadas(new Set())}>Limpar seleção</Button>}
          <Button type="button" size="sm" onClick={() => setDialogo(true)} disabled={marcadas.size === 0 || bloqueio !== null}>Montar prorrogação{marcadas.size > 0 ? ` (${marcadas.size})` : ""}</Button>
        </span>
        {bloqueio && marcadas.size > 0 && <span className="basis-full text-xs text-destructive">{bloqueio}</span>}
      </div>

      {dialogo && (
        <DialogoProrrogacao
          itens={selecionados.map((t) => ({ t, novo: novoDe(t), justificativa: marcacaoDe(t.chave).justificativa }))}
          totalCentavos={total}
          aoFechar={() => setDialogo(false)}
          aoCriar={(id) => { setMarcadas(new Set()); setDialogo(false); router.push(`${ROTA_AKF}/comunicacoes/${id}`); }}
        />
      )}

      <div className="overflow-x-auto rounded-[3px] border border-grade">
        <Table className="cartoes" aoFiltrar={aoFiltrar}>
          <TableHeader>
            <TableRow>
              <TableHead className="w-8">
                <input type="checkbox" className="size-4" aria-label="Marcar todos os visíveis" checked={selecionaveis.length > 0 && selecionaveis.every((t) => marcadas.has(t.chave))} onChange={() => alternar(selecionaveis.map((t) => t.chave))} disabled={selecionaveis.length === 0} />
              </TableHead>
              <TableHead>Documento</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Vencimento atual</TableHead>
              <TableHead className="text-right">Valor</TableHead>
              <TableHead>Novo vencimento</TableHead>
              <TableHead>Justificativa</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.map((t) => {
              const marcado = marcadas.has(t.chave);
              const m = marcacaoDe(t.chave);
              const erro = marcado ? erroDoVencimento(t, novoDe(t), hoje) : null;
              return (
                <TableRow key={t.chave} className={t.aberta ? "opacity-60" : undefined}>
                  <TableCell>{!t.aberta && <input type="checkbox" className="size-4" aria-label={`Marcar ${t.documento}`} checked={marcado} onChange={() => alternar([t.chave])} />}</TableCell>
                  <TableCell className="font-medium tabular-nums">
                    <Link href={`/financeiro/recebiveis/${t.tituloId}`} className="hover:underline">{t.documento}</Link>
                    {t.parteId && <Badge className="ml-1.5 bg-amber-100 text-amber-900">Parte</Badge>}
                    {t.unidade === "contagem" && <Badge variant="outline" className="ml-1.5">{ROTULO_UNIDADE.contagem}</Badge>}
                    {t.aberta && <span className="block text-[11px] font-normal text-muted-foreground"><Link href={`${ROTA_AKF}/comunicacoes/${t.aberta.id}`} className="hover:underline">na prorrogação nº {t.aberta.numero}</Link></span>}
                  </TableCell>
                  <TableCell className="max-w-72 truncate" title={t.cliente}>{t.cliente}</TableCell>
                  <TableCell className="tabular-nums">{formatarData(t.vencimento)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatarMoeda(t.valorCentavos)}</TableCell>
                  <TableCell>
                    {!t.aberta && (
                      <>
                        <Input type="date" value={m.vencimentoNovo} onChange={(e) => { alterar(t.chave, { vencimentoNovo: e.target.value }); if (!marcado && e.target.value) alternar([t.chave]); }}
                          aria-label={`Novo vencimento de ${t.documento}`} aria-invalid={erro ? true : undefined} className={`h-8 w-40 ${erro ? "border-destructive" : ""}`} />
                        {marcado && !erro && <span className="block text-[11px] text-muted-foreground">+{diasProrrogados(t.vencimento, novoDe(t))} dias{!m.vencimentoNovo && paraTodos ? " (para todos)" : ""}</span>}
                        {erro && <span className="block text-[11px] text-destructive">{erro}</span>}
                      </>
                    )}
                  </TableCell>
                  <TableCell>{!t.aberta && <Input value={m.justificativa} onChange={(e) => alterar(t.chave, { justificativa: e.target.value })} maxLength={300} aria-label={`Justificativa de ${t.documento}`} className="h-8 w-56" />}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {visiveis.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Nenhum título com esse filtro.</p>}
    </div>
  );
}

function DialogoProrrogacao({ itens, totalCentavos, aoFechar, aoCriar }: {
  itens: { t: TituloNaAkf; novo: string; justificativa: string }[]; totalCentavos: number; aoFechar: () => void; aoCriar: (id: string) => void;
}) {
  // Gerada ao abrir: repetir a gravação (duplo clique, página atualizada) devolve a mesma prorrogação.
  const [chave] = useState(() => crypto.randomUUID());
  const [motivo, setMotivo] = useState("");
  const [cancelarBoleto, setCancelarBoleto] = useState(true);
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();

  function montar() {
    iniciar(async () => {
      const r = await criarProrrogacao({
        chave, motivo, cancelarBoleto,
        itens: itens.map((i) => ({ tituloId: i.t.tituloId, parteId: i.t.parteId, vencimentoNovo: i.novo, justificativa: i.justificativa })),
      });
      if (r.ok) {
        toast.success(r.aviso);
        aoCriar(r.id);
      } else {
        setErro(r.erro);
      }
    });
  }

  return (
    <Dialog open onOpenChange={(v) => { if (!v) aoFechar(); }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Montar prorrogação</DialogTitle>
          <DialogDescription>
            {itens.length} {itens.length === 1 ? "título" : "títulos"} · {formatarMoeda(totalCentavos)}. A prorrogação fica em montagem; na página dela você confere o e-mail e cria o rascunho no Gmail.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="akf-motivo-pr" className="text-sm font-medium">Motivo (vai no e-mail)</label>
            <Textarea id="akf-motivo-pr" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} placeholder="Ex.: condição comercial: o cliente passou nova programação de pagamento" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="size-4" checked={cancelarBoleto} onChange={(e) => setCancelarBoleto(e.target.checked)} />
            Pedir à AKF para cancelar o boleto atual e emitir novo
          </label>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={aoFechar} disabled={pendente}>Voltar</Button>
            <Button type="button" onClick={montar} disabled={pendente}>{pendente ? "Montando…" : "Montar prorrogação"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
