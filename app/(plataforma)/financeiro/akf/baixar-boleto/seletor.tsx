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
import { diasProrrogados, ROTULO_UNIDADE } from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { criarBaixaBoleto } from "../comunicacoes/acoes";
import type { TituloNaAkf } from "../comunicacoes/dados";

export function SeletorBaixaBoleto({ titulos, hoje }: { titulos: TituloNaAkf[]; hoje: string }) {
  const router = useRouter();
  const [marcadas, setMarcadas] = useState<Set<string>>(new Set());
  const [filtro, setFiltro] = useState("");
  const [dialogo, setDialogo] = useState(false);
  const { visivel, aoFiltrar } = useLinhasVisiveis();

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
  const total = selecionados.reduce((s, t) => s + t.valorCentavos, 0);
  const bloqueio = new Set(selecionados.map((t) => t.unidade)).size > 1 ? "Uma solicitação por unidade: separe Matriz e Filial Contagem." : null;

  return (
    <div>
      <div className="sticky top-0 z-10 -mx-1 mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[3px] border border-grade bg-marca-clara px-3 py-2 text-sm shadow-sm">
        <strong className="tabular-nums">{marcadas.size} {marcadas.size === 1 ? "marcado" : "marcados"} · {formatarMoeda(total)}</strong>
        <label className="flex items-center gap-1 text-[13px]">
          Filtrar
          <Input value={filtro} onChange={(e) => setFiltro(e.target.value)} placeholder="Cliente ou documento" aria-label="Filtrar por cliente ou documento" className="h-7 w-52 bg-white" />
        </label>
        <span className="ml-auto flex items-center gap-2">
          {marcadas.size > 0 && <Button type="button" variant="ghost" size="sm" onClick={() => setMarcadas(new Set())}>Limpar seleção</Button>}
          <Button type="button" size="sm" onClick={() => setDialogo(true)} disabled={marcadas.size === 0 || bloqueio !== null}>Montar baixa de boleto{marcadas.size > 0 ? ` (${marcadas.size})` : ""}</Button>
        </span>
        {bloqueio && <span className="basis-full text-xs text-destructive">{bloqueio}</span>}
      </div>

      {dialogo && (
        <DialogoBaixa itens={selecionados} totalCentavos={total} aoFechar={() => setDialogo(false)}
          aoCriar={(id) => { setMarcadas(new Set()); setDialogo(false); router.push(`${ROTA_AKF}/comunicacoes/${id}`); }} />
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
              <TableHead>Vencimento</TableHead>
              <TableHead>Atraso</TableHead>
              <TableHead className="text-right">Valor</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visiveis.map((t) => (
              <TableRow key={t.chave} className={t.aberta ? "opacity-60" : undefined}>
                <TableCell>{!t.aberta && <input type="checkbox" className="size-4" aria-label={`Marcar ${t.documento}`} checked={marcadas.has(t.chave)} onChange={() => alternar([t.chave])} />}</TableCell>
                <TableCell className="font-medium tabular-nums">
                  <Link href={`/financeiro/recebiveis/${t.tituloId}`} className="hover:underline">{t.documento}</Link>
                  {t.parteId && <Badge className="ml-1.5 bg-amber-100 text-amber-900">Parte</Badge>}
                  {t.unidade === "contagem" && <Badge variant="outline" className="ml-1.5">{ROTULO_UNIDADE.contagem}</Badge>}
                  {t.aberta && <span className="block text-[11px] font-normal text-muted-foreground"><Link href={`${ROTA_AKF}/comunicacoes/${t.aberta.id}`} className="hover:underline">na baixa de boleto nº {t.aberta.numero}</Link></span>}
                </TableCell>
                <TableCell className="max-w-72 truncate" title={t.cliente}>{t.cliente}</TableCell>
                <TableCell className="tabular-nums">{formatarData(t.vencimento)}</TableCell>
                <TableCell className="tabular-nums text-destructive">{diasProrrogados(t.vencimento, hoje)} dias</TableCell>
                <TableCell className="text-right tabular-nums">{formatarMoeda(t.valorCentavos)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {visiveis.length === 0 && <p className="p-4 text-center text-sm text-muted-foreground">Nenhum título com esse filtro.</p>}
    </div>
  );
}

function DialogoBaixa({ itens, totalCentavos, aoFechar, aoCriar }: { itens: TituloNaAkf[]; totalCentavos: number; aoFechar: () => void; aoCriar: (id: string) => void }) {
  // Gerada ao abrir: repetir a gravação (duplo clique, página atualizada) devolve a mesma solicitação.
  const [chave] = useState(() => crypto.randomUUID());
  const [observacao, setObservacao] = useState("");
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();

  function montar() {
    iniciar(async () => {
      const r = await criarBaixaBoleto({ chave, observacao, itens: itens.map((t) => ({ tituloId: t.tituloId, parteId: t.parteId })) });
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
          <DialogTitle>Montar baixa de boleto</DialogTitle>
          <DialogDescription>
            {itens.length} {itens.length === 1 ? "título" : "títulos"} · {formatarMoeda(totalCentavos)}. O e-mail pede a baixa do boleto porque o título não foi pago e vai a cartório. A solicitação fica em montagem; na página dela você confere o e-mail e cria o rascunho no Gmail.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-1.5">
            <label htmlFor="akf-obs-baixa" className="text-sm font-medium">Observação (opcional; vai no e-mail)</label>
            <Textarea id="akf-obs-baixa" value={observacao} onChange={(e) => setObservacao(e.target.value)} maxLength={500} rows={3} />
          </div>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={aoFechar} disabled={pendente}>Voltar</Button>
            <Button type="button" onClick={montar} disabled={pendente}>{pendente ? "Montando…" : "Montar baixa de boleto"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
