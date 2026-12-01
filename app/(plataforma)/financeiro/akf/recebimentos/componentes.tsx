"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import {
  FORMAS_RECEBIMENTO, ROTULO_FORMA, ROTULO_STATUS_RECEBIMENTO, ROTULO_UNIDADE, type FormaRecebimento, type StatusRecebimento, type Unidade,
} from "@/lib/modulos/financeiro/akf/comunicacao";
import { formatarReais, lerValorDigitado, ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { buscarTitulosParaReceber, cancelarRecebimento, criarRepasse, registrarRecebimento, type TituloParaReceber } from "../comunicacoes/acoes";

export type Conta = { id: string; rotulo: string };
export type LinhaRecebimento = {
  id: string; tituloId: string; documento: string; cliente: string; unidade: Unidade; dataDeposito: string; valorCentavos: number;
  valorTituloCentavos: number; recebidoTotalCentavos: number; forma: string; conta: string | null; observacao: string | null;
  status: StatusRecebimento; parte: boolean; operacao: { id: string; numero: number } | null; criadoPorNome: string | null;
};

const SELECT = "h-9 rounded-md border bg-background px-2 text-sm";
const COR: Record<StatusRecebimento, "default" | "secondary" | "outline" | "destructive"> = { recebido: "outline", comunicado: "default", repassado: "secondary", cancelado: "destructive" };
const reais = (t: string) => {
  const c = lerValorDigitado(t);
  return typeof c === "number" ? c / 100 : Number.NaN;
};

/** Busca o título (inclusive já baixado no Consistem), escolhe e registra o recebimento. */
export function RegistrarRecebimento({ hoje, contas }: { hoje: string; contas: Conta[] }) {
  const router = useRouter();
  const [termo, setTermo] = useState("");
  const [achados, setAchados] = useState<TituloParaReceber[]>();
  const [escolhido, setEscolhido] = useState<TituloParaReceber>();
  const [data, setData] = useState(hoje);
  const [valor, setValor] = useState("");
  const [forma, setForma] = useState<FormaRecebimento>("pix");
  const [conta, setConta] = useState("");
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();

  const buscar = () => iniciar(async () => {
    setErro(undefined);
    const r = await buscarTitulosParaReceber(termo);
    if (r.ok) setAchados(r.titulos);
    else setErro(r.erro);
  });
  const escolher = (t: TituloParaReceber) => {
    setEscolhido(t);
    setValor(formatarReais(Math.max(t.valorCentavos - t.recebidoCentavos, 0)));
    setErro(undefined);
  };
  const registrar = () => iniciar(async () => {
    if (!escolhido) return;
    const r = await registrarRecebimento({ tituloId: escolhido.tituloId, parteId: escolhido.parteId, data, valor: reais(valor), forma, contaId: conta || null, observacao: obs });
    if (r.ok) {
      toast.success(r.aviso);
      setEscolhido(undefined); setAchados(undefined); setTermo(""); setObs(""); setValor("");
      router.refresh();
    } else {
      setErro(r.erro);
    }
  });

  return (
    <section className="space-y-3 rounded-[3px] border border-grade p-4">
      <h2 className="text-base font-bold">Registrar recebimento</h2>
      <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); buscar(); }}>
        <Input value={termo} onChange={(e) => setTermo(e.target.value)} placeholder="Documento ou cliente" aria-label="Buscar título por documento ou cliente" className="w-64" />
        <Button type="submit" variant="outline" size="sm" disabled={pendente}>Buscar</Button>
      </form>
      {achados && achados.length === 0 && <p className="text-sm text-muted-foreground">Nenhum título da AKF (inteiro ou parte antecipada) com essa busca.</p>}
      {achados && achados.length > 0 && !escolhido && (
        <div className="overflow-x-auto rounded-[3px] border border-grade">
          <Table className="cartoes" interativa={false}>
            <TableHeader>
              <TableRow>
                <TableHead>Documento</TableHead><TableHead>Cliente</TableHead><TableHead>Vencimento</TableHead>
                <TableHead className="text-right">Valor</TableHead><TableHead className="text-right">Já recebido</TableHead><TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {achados.map((t) => (
                <TableRow key={`${t.tituloId}|${t.parteId ?? ""}`}>
                  <TableCell className="font-medium tabular-nums">
                    {t.documento}
                    {t.parteId && <Badge className="ml-1.5 bg-amber-100 text-amber-900">Parte</Badge>}
                    {t.pago && <Badge variant="outline" className="ml-1.5" title="Baixado no Consistem (o pago direto à Neo é baixado como liquidação da AKF)">Baixado</Badge>}
                    {t.unidade === "contagem" && <Badge variant="outline" className="ml-1.5">{ROTULO_UNIDADE.contagem}</Badge>}
                  </TableCell>
                  <TableCell className="max-w-72 truncate">{t.cliente}</TableCell>
                  <TableCell className="tabular-nums">{formatarData(t.vencimento)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatarMoeda(t.valorCentavos)}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.recebidoCentavos > 0 ? formatarMoeda(t.recebidoCentavos) : "—"}</TableCell>
                  <TableCell className="text-right"><Button type="button" size="sm" variant="outline" onClick={() => escolher(t)}>Escolher</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      {escolhido && (
        <div className="grid gap-3">
          <p className="text-sm">
            <strong>{escolhido.documento}</strong> · {escolhido.cliente}{escolhido.parteId ? " · parte antecipada" : ""} · valor {formatarMoeda(escolhido.valorCentavos)}
            {escolhido.recebidoCentavos > 0 && <> · já recebido {formatarMoeda(escolhido.recebidoCentavos)} · pendente {formatarMoeda(Math.max(escolhido.valorCentavos - escolhido.recebidoCentavos, 0))}</>}
            <Button type="button" variant="link" size="sm" onClick={() => setEscolhido(undefined)}>trocar</Button>
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-sm font-medium">Data do depósito<Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="w-40" /></label>
            <label className="grid gap-1 text-sm font-medium">Valor recebido<Input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="w-40" /></label>
            <label className="grid gap-1 text-sm font-medium">Forma
              <select value={forma} onChange={(e) => setForma(e.target.value as FormaRecebimento)} className={SELECT}>
                {FORMAS_RECEBIMENTO.map((f) => <option key={f} value={f}>{ROTULO_FORMA[f]}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm font-medium">Conta que recebeu (opcional)
              <select value={conta} onChange={(e) => setConta(e.target.value)} className={SELECT}>
                <option value="">—</option>
                {contas.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
              </select>
            </label>
          </div>
          <label className="grid gap-1 text-sm font-medium">Observação (vai no e-mail do repasse; obrigatória se passar do valor)
            <Textarea value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} rows={2} placeholder="Ex.: cliente pagou com juros; saldo será prorrogado" />
          </label>
          <div><Button type="button" onClick={registrar} disabled={pendente}>{pendente ? "Registrando…" : "Registrar recebimento"}</Button></div>
        </div>
      )}
      {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
    </section>
  );
}

/** Lista; marca recebimentos "recebido" para comunicar o repasse; cancela recebimento lançado por engano. */
export function ListaRecebimentos({ linhas, contas, hoje, podeOperar }: { linhas: LinhaRecebimento[]; contas: Conta[]; hoje: string; podeOperar: boolean }) {
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [dialogo, setDialogo] = useState(false);
  const [cancelar, setCancelar] = useState<LinhaRecebimento>();
  const livres = linhas.filter((l) => l.status === "recebido" && !l.operacao);
  const selecionados = linhas.filter((l) => marcados.has(l.id));
  const unidades = new Set(selecionados.map((l) => l.unidade));
  const soma = selecionados.reduce((s, l) => s + l.valorCentavos, 0);
  const alternar = (ids: string[]) => setMarcados((a) => {
    const n = new Set(a);
    const todos = ids.every((id) => n.has(id));
    for (const id of ids) if (todos) n.delete(id); else n.add(id);
    return n;
  });

  return (
    <div>
      {podeOperar && livres.length > 0 && (
        <div className="sticky top-0 z-10 -mx-1 mb-2 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-[3px] border border-grade bg-marca-clara px-3 py-2 text-sm shadow-sm">
          <strong className="tabular-nums">{marcados.size} {marcados.size === 1 ? "recebimento marcado" : "recebimentos marcados"} · {formatarMoeda(soma)}</strong>
          {unidades.size > 1 && <span className="text-xs text-destructive">Um repasse por unidade: separe Matriz e Filial Contagem.</span>}
          <Button type="button" size="sm" className="ml-auto" onClick={() => setDialogo(true)} disabled={marcados.size === 0 || unidades.size > 1}>Comunicar repasse{marcados.size > 0 ? ` (${marcados.size})` : ""}</Button>
        </div>
      )}
      {dialogo && <DialogoRepasse selecionados={selecionados} somaCentavos={soma} contas={contas} hoje={hoje} aoFechar={() => setDialogo(false)} />}
      {cancelar && <DialogoCancelar linha={cancelar} aoFechar={() => setCancelar(undefined)} />}
      <div className="overflow-x-auto rounded-[3px] border border-grade">
        <Table className="cartoes">
          <TableHeader>
            <TableRow>
              {podeOperar && (
                <TableHead className="w-8">
                  <input type="checkbox" className="size-4" aria-label="Marcar todos" checked={livres.length > 0 && livres.every((l) => marcados.has(l.id))} onChange={() => alternar(livres.map((l) => l.id))} disabled={livres.length === 0} />
                </TableHead>
              )}
              <TableHead>Depósito</TableHead>
              <TableHead>Documento</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Unidade</TableHead>
              <TableHead className="text-right">Recebido</TableHead>
              <TableHead className="text-right">Valor do título</TableHead>
              <TableHead>Forma</TableHead>
              <TableHead>Situação</TableHead>
              <TableHead>Observação</TableHead>
              {podeOperar && <TableHead />}
            </TableRow>
          </TableHeader>
          <TableBody>
            {linhas.map((l) => {
              const livre = l.status === "recebido" && !l.operacao;
              return (
                <TableRow key={l.id}>
                  {podeOperar && <TableCell>{livre && <input type="checkbox" className="size-4" aria-label={`Marcar ${l.documento}`} checked={marcados.has(l.id)} onChange={() => alternar([l.id])} />}</TableCell>}
                  <TableCell className="tabular-nums">{formatarData(l.dataDeposito)}</TableCell>
                  <TableCell className="font-medium tabular-nums">
                    <Link href={`/financeiro/recebiveis/${l.tituloId}`} className="hover:underline">{l.documento}</Link>
                    {l.parte && <Badge className="ml-1.5 bg-amber-100 text-amber-900">Parte</Badge>}
                  </TableCell>
                  <TableCell className="max-w-64 truncate" title={l.cliente}>{l.cliente}</TableCell>
                  <TableCell>{ROTULO_UNIDADE[l.unidade]}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatarMoeda(l.valorCentavos)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {formatarMoeda(l.valorTituloCentavos)}
                    {l.recebidoTotalCentavos < l.valorTituloCentavos && <span className="block text-[11px]">pendente {formatarMoeda(l.valorTituloCentavos - l.recebidoTotalCentavos)}</span>}
                  </TableCell>
                  <TableCell>{ROTULO_FORMA[l.forma as FormaRecebimento] ?? l.forma}{l.conta ? <span className="block text-[11px] text-muted-foreground">{l.conta}</span> : null}</TableCell>
                  <TableCell>
                    <Badge variant={COR[l.status]}>{ROTULO_STATUS_RECEBIMENTO[l.status]}</Badge>
                    {l.operacao && <Link href={`${ROTA_AKF}/comunicacoes/${l.operacao.id}`} className="block text-[11px] hover:underline">repasse nº {l.operacao.numero}</Link>}
                  </TableCell>
                  <TableCell className="max-w-56 truncate text-muted-foreground" title={l.observacao ?? undefined}>{l.observacao ?? "—"}</TableCell>
                  {podeOperar && <TableCell className="text-right">{livre && <Button type="button" variant="ghost" size="sm" onClick={() => setCancelar(l)}>Cancelar</Button>}</TableCell>}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

function DialogoRepasse({ selecionados, somaCentavos, contas, hoje, aoFechar }: { selecionados: LinhaRecebimento[]; somaCentavos: number; contas: Conta[]; hoje: string; aoFechar: () => void }) {
  const router = useRouter();
  // Gerada ao abrir: repetir a gravação devolve a mesma comunicação.
  const [chave] = useState(() => crypto.randomUUID());
  const [valor, setValor] = useState(formatarReais(somaCentavos));
  const [data, setData] = useState(hoje);
  const [conta, setConta] = useState(contas[0]?.id ?? "");
  const [justificativa, setJustificativa] = useState("");
  const [isencao, setIsencao] = useState(false);
  const [obs, setObs] = useState("");
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();
  const digitado = lerValorDigitado(valor);
  const diferenca = typeof digitado === "number" ? digitado - somaCentavos : 0;

  const montar = () => iniciar(async () => {
    const r = await criarRepasse({ chave, recebimentos: selecionados.map((l) => l.id), valor: reais(valor), data, contaId: conta, justificativa, isencao, observacao: obs });
    if (r.ok) {
      toast.success(r.aviso);
      router.push(`${ROTA_AKF}/comunicacoes/${r.id}`);
    } else {
      setErro(r.erro);
    }
  });

  return (
    <Dialog open onOpenChange={(v) => { if (!v) aoFechar(); }}>
      <DialogContent className="max-h-[90svh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Comunicar repasse à AKF</DialogTitle>
          <DialogDescription>
            {selecionados.length} {selecionados.length === 1 ? "recebimento" : "recebimentos"} · {formatarMoeda(somaCentavos)}. Na página da comunicação você anexa o comprovante, confere o e-mail e cria o rascunho.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <div className="flex flex-wrap gap-3">
            <label className="grid gap-1 text-sm font-medium">Valor do repasse<Input value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="w-40" /></label>
            <label className="grid gap-1 text-sm font-medium">Data do repasse<Input type="date" value={data} onChange={(e) => setData(e.target.value)} className="w-40" /></label>
          </div>
          <label className="grid gap-1 text-sm font-medium">Conta de onde sai o repasse
            <select value={conta} onChange={(e) => setConta(e.target.value)} className={SELECT}>
              {contas.length === 0 && <option value="">Nenhuma conta cadastrada</option>}
              {contas.map((c) => <option key={c.id} value={c.id}>{c.rotulo}</option>)}
            </select>
          </label>
          {diferenca !== 0 && (
            <label className="grid gap-1 text-sm font-medium">
              <span className="text-amber-800">Diferença de {formatarMoeda(Math.abs(diferenca))} ({diferenca < 0 ? "repasse menor" : "repasse maior"} que o recebido): explique</span>
              <Textarea value={justificativa} onChange={(e) => setJustificativa(e.target.value)} maxLength={500} rows={2} placeholder="Ex.: tarifa descontada conforme combinado com a AKF" />
            </label>
          )}
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4" checked={isencao} onChange={(e) => setIsencao(e.target.checked)} /> Pedir isenção de juros e multa</label>
          <label className="grid gap-1 text-sm font-medium">Observação (opcional; vai no e-mail)<Textarea value={obs} onChange={(e) => setObs(e.target.value)} maxLength={500} rows={2} /></label>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={aoFechar} disabled={pendente}>Voltar</Button>
            <Button type="button" onClick={montar} disabled={pendente || !conta}>{pendente ? "Montando…" : "Montar comunicação"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function DialogoCancelar({ linha, aoFechar }: { linha: LinhaRecebimento; aoFechar: () => void }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();
  const ok = () => iniciar(async () => {
    const r = await cancelarRecebimento({ id: linha.id, motivo });
    if (r.ok) {
      toast.success(r.aviso);
      aoFechar();
      router.refresh();
    } else {
      setErro(r.erro);
    }
  });
  return (
    <Dialog open onOpenChange={(v) => { if (!v) aoFechar(); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Cancelar recebimento</DialogTitle>
          <DialogDescription>{linha.documento} · {formatarMoeda(linha.valorCentavos)} de {formatarData(linha.dataDeposito)}. Use só para lançamento por engano; o registro continua no histórico.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          <label className="grid gap-1 text-sm font-medium">Motivo<Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} /></label>
          {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={aoFechar} disabled={pendente}>Voltar</Button>
            <Button type="button" variant="destructive" onClick={ok} disabled={pendente}>{pendente ? "Cancelando…" : "Cancelar recebimento"}</Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
