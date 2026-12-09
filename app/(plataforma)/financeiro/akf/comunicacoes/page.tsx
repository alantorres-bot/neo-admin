import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  COR_STATUS, ehStatusOperacao, ehTipoOperacao, ROTULO_STATUS, ROTULO_TIPO, ROTULO_UNIDADE, STATUS_OPERACAO, TIPOS_OPERACAO, type Unidade,
} from "@/lib/modulos/financeiro/akf/comunicacao";
import { ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import { formatarData, formatarMoeda } from "@/lib/modulos/financeiro/recebiveis/formatos";
import { temAcesso } from "@/lib/nucleo/permissoes";
import { exigirSessao } from "@/lib/nucleo/sessao";
import { criarClienteServidor } from "@/lib/supabase/servidor";
import { listarOperacoes } from "./dados";

export const metadata: Metadata = { title: "Comunicações com a AKF" };

const POR_PAGINA = 50;
const SELECT = "h-9 rounded-md border bg-background px-2 text-sm";
const primeiro = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
const dataOuNulo = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

export default async function PaginaComunicacoes({ searchParams }: PageProps<"/financeiro/akf/comunicacoes">) {
  const sessao = await exigirSessao();
  const modulo = sessao.modulos.find((m) => m.codigo === "financeiro.akf");
  if (!modulo || !modulo.ativo || !temAcesso(sessao.acesso, "financeiro")) notFound();
  const podeOperar = temAcesso(sessao.acesso, "financeiro", "operador");

  const p = await searchParams;
  const tipoPedido = primeiro(p.tipo);
  const tipo = ehTipoOperacao(tipoPedido) ? tipoPedido : null;
  const statusPedido = primeiro(p.status);
  const status = ehStatusOperacao(statusPedido) ? statusPedido : null;
  const unidadePedida = primeiro(p.unidade);
  const unidade: Unidade | null = unidadePedida === "matriz" || unidadePedida === "contagem" ? unidadePedida : null;
  const busca = primeiro(p.busca).slice(0, 80);
  const de = dataOuNulo(primeiro(p.de));
  const ate = dataOuNulo(primeiro(p.ate));
  const pagina = Math.max(1, Number.parseInt(primeiro(p.pagina), 10) || 1);

  const supabase = await criarClienteServidor();
  const { linhas, total } = await listarOperacoes(supabase, { tipo, status, unidade, busca, de, ate, pagina, porPagina: POR_PAGINA });
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));
  const filtros = { ...(tipo ? { tipo } : {}), ...(status ? { status } : {}), ...(unidade ? { unidade } : {}), ...(busca ? { busca } : {}), ...(de ? { de } : {}), ...(ate ? { ate } : {}) };
  const link = (n: number) => `${ROTA_AKF}/comunicacoes?${new URLSearchParams({ ...filtros, ...(n > 1 ? { pagina: String(n) } : {}) })}`;

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" render={<Link href={ROTA_AKF} />}><ArrowLeft /> Voltar à AKF</Button>
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Comunicações com a AKF</h1>
        <p className="text-sm text-muted-foreground">
          Tudo o que foi pedido ou informado à AKF, com os títulos copiados no momento. O Neo Admin só cria o rascunho no Gmail; quem confere e envia
          é uma pessoa, que depois marca &quot;enviado&quot; e registra a resposta. Nada é apagado.
        </p>
        {podeOperar && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" render={<Link href={`${ROTA_AKF}/solicitar`} />}>Solicitar antecipação</Button>
            <Button size="sm" render={<Link href={`${ROTA_AKF}/prorrogar`} />}>Solicitar prorrogação</Button>
            <Button size="sm" render={<Link href={`${ROTA_AKF}/baixar-boleto`} />}>Solicitar baixa de boleto</Button>
            <Button size="sm" render={<Link href={`${ROTA_AKF}/recebimentos`} />}>Recebimentos e repasses</Button>
          </div>
        )}
      </div>

      <form method="get" className="flex flex-wrap items-end gap-2" role="search">
        <div className="space-y-1">
          <Label htmlFor="akf-tipo">Tipo</Label>
          <select id="akf-tipo" name="tipo" defaultValue={tipo ?? ""} className={SELECT}>
            <option value="">Todos</option>
            {TIPOS_OPERACAO.map((t) => <option key={t} value={t}>{ROTULO_TIPO[t]}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="akf-status">Situação</Label>
          <select id="akf-status" name="status" defaultValue={status ?? ""} className={SELECT}>
            <option value="">Todas</option>
            {STATUS_OPERACAO.map((s) => <option key={s} value={s}>{ROTULO_STATUS[s]}</option>)}
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="akf-unidade">Unidade</Label>
          <select id="akf-unidade" name="unidade" defaultValue={unidade ?? ""} className={SELECT}>
            <option value="">Todas</option>
            <option value="matriz">{ROTULO_UNIDADE.matriz}</option>
            <option value="contagem">{ROTULO_UNIDADE.contagem}</option>
          </select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="akf-busca">Cliente ou documento</Label>
          <Input id="akf-busca" name="busca" defaultValue={busca} maxLength={80} className="w-52" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="akf-de">De</Label>
          <Input id="akf-de" name="de" type="date" defaultValue={de ?? ""} className="w-40" />
        </div>
        <div className="space-y-1">
          <Label htmlFor="akf-ate">Até</Label>
          <Input id="akf-ate" name="ate" type="date" defaultValue={ate ?? ""} className="w-40" />
        </div>
        <Button type="submit" variant="outline">Filtrar</Button>
        {Object.keys(filtros).length > 0 && <Button variant="ghost" render={<Link href={`${ROTA_AKF}/comunicacoes`} />}>Limpar</Button>}
      </form>

      {linhas.length === 0 ? (
        <p className="rounded-[3px] border border-dashed p-8 text-center text-sm text-muted-foreground">Nenhuma comunicação com estes filtros.</p>
      ) : (
        <div className="overflow-x-auto rounded-[3px] border border-grade">
          <Table className="cartoes">
            <TableHeader>
              <TableRow>
                <TableHead>Nº</TableHead>
                <TableHead>Data</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead>Situação</TableHead>
                <TableHead>Unidade</TableHead>
                <TableHead>Clientes</TableHead>
                <TableHead className="text-right">Títulos</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Montada por</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {linhas.map((o) => (
                <TableRow key={o.id}>
                  <TableCell className="font-medium tabular-nums"><Link href={`${ROTA_AKF}/comunicacoes/${o.id}`} className="hover:underline">{o.numero}</Link></TableCell>
                  <TableCell className="tabular-nums">{formatarData(o.data)}</TableCell>
                  <TableCell>{ROTULO_TIPO[o.tipo]}</TableCell>
                  <TableCell><Badge variant={COR_STATUS[o.status]}>{ROTULO_STATUS[o.status]}</Badge></TableCell>
                  <TableCell>{o.unidade ? ROTULO_UNIDADE[o.unidade] : "—"}</TableCell>
                  <TableCell className="max-w-72 truncate" title={o.clientes ?? undefined}>{o.clientes ?? "—"}</TableCell>
                  <TableCell className="text-right tabular-nums">{o.itens}</TableCell>
                  <TableCell className="text-right font-medium tabular-nums">{formatarMoeda(o.totalCentavos)}</TableCell>
                  <TableCell>{o.criadoPorNome ?? "—"}</TableCell>
                  <TableCell className="text-right"><Button variant="outline" size="sm" render={<Link href={`${ROTA_AKF}/comunicacoes/${o.id}`} />}>Abrir</Button></TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>{total} {total === 1 ? "comunicação" : "comunicações"}</span>
        {totalPaginas > 1 && (
          <span className="flex items-center gap-2">
            {pagina > 1 && <Button variant="outline" size="sm" render={<Link href={link(pagina - 1)} />}>Anterior</Button>}
            Página {pagina} de {totalPaginas}
            {pagina < totalPaginas && <Button variant="outline" size="sm" render={<Link href={link(pagina + 1)} />}>Próxima</Button>}
          </span>
        )}
      </div>
    </div>
  );
}
