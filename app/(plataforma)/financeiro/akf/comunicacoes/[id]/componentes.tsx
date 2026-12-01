"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { lerValorDigitado, ROTA_AKF } from "@/lib/modulos/financeiro/akf/solicitacao";
import {
  anexarArquivo, cancelarOperacao, concluirOperacao, criarRascunho, excluirOperacao, marcarEnviada, registrarRepasseRealizado, registrarResposta,
  type Resultado,
} from "../acoes";

/** "Criar rascunho no Gmail": grava a mensagem e chama a Edge Function; mostra o link do rascunho quando pronto. */
export function BotaoRascunhoGmail({ id, desativado }: { id: string; desativado: boolean }) {
  const router = useRouter();
  const [link, setLink] = useState<string>();
  const [pendente, iniciar] = useTransition();

  function criar() {
    iniciar(async () => {
      const r = await criarRascunho(id);
      if (r.ok) {
        setLink(r.url);
        toast.success(r.aviso ?? "Rascunho criado no Gmail. Confira e envie por lá.");
        router.refresh();
      } else {
        toast.error(r.erro);
      }
    });
  }

  if (link) return <Button render={<a href={link} target="_blank" rel="noreferrer" />}>Abrir o rascunho no Gmail</Button>;
  return (
    <Button type="button" onClick={criar} disabled={pendente || desativado} title={desativado ? "Cadastre um contato da AKF com e-mail" : "Cria o rascunho na sua caixa (ou na caixa fixa); nada é enviado"}>
      {pendente ? "Criando rascunho…" : "Criar rascunho no Gmail"}
    </Button>
  );
}

/** Botão que abre um diálogo com campos e executa a ação; erros do banco aparecem no próprio diálogo. */
function BotaoDialogo({ rotulo, titulo, descricao, confirmar, variante = "outline", varianteConfirmar = "default", campos, executar, aoAbrir }: {
  rotulo: string; titulo: string; descricao: string; confirmar: string;
  variante?: "default" | "outline" | "destructive"; varianteConfirmar?: "default" | "destructive";
  campos?: ReactNode; executar: () => Promise<Resultado>; aoAbrir?: () => void;
}) {
  const router = useRouter();
  const [aberto, setAberto] = useState(false);
  const [erro, setErro] = useState<string>();
  const [pendente, iniciar] = useTransition();

  function ok() {
    iniciar(async () => {
      const r = await executar();
      if (r.ok) {
        toast.success(r.aviso);
        setAberto(false);
        router.refresh();
      } else {
        setErro(r.erro);
      }
    });
  }

  return (
    <>
      <Button type="button" variant={variante} onClick={() => { setErro(undefined); aoAbrir?.(); setAberto(true); }}>{rotulo}</Button>
      {aberto && (
        <Dialog open onOpenChange={(v) => { if (!v) setAberto(false); }}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{titulo}</DialogTitle>
              <DialogDescription>{descricao}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3">
              {campos}
              {erro && <p role="alert" className="text-sm text-destructive">{erro}</p>}
              <div className="flex justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => setAberto(false)} disabled={pendente}>Voltar</Button>
                <Button type="button" variant={varianteConfirmar} onClick={ok} disabled={pendente}>{pendente ? "Gravando…" : confirmar}</Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

const Campo = ({ id, rotulo, children }: { id: string; rotulo: string; children: ReactNode }) => (
  <div className="grid gap-1.5"><label htmlFor={id} className="text-sm font-medium">{rotulo}</label>{children}</div>
);

/** Valor digitado em reais → número em reais (ou NaN, que o servidor recusa com a mensagem certa). */
const reais = (t: string) => {
  const c = lerValorDigitado(t);
  return typeof c === "number" ? c / 100 : Number.NaN;
};

export function BotaoMarcarEnviada({ id, numero }: { id: string; numero: number }) {
  return (
    <BotaoDialogo rotulo="Marcar como enviado" titulo={`Confirmar envio da nº ${numero}`} confirmar="Já enviei" variante="default"
      descricao="Confirme só depois de enviar o e-mail pelo Gmail. O Neo Admin não vê a caixa de saída: o registro vale como a sua confirmação."
      executar={() => marcarEnviada(id)} />
  );
}

export function BotaoRegistrarResposta({ id, numero }: { id: string; numero: number }) {
  const [resposta, setResposta] = useState<"aprovada" | "recusada">("aprovada");
  const [obs, setObs] = useState("");
  const [custas, setCustas] = useState("");
  return (
    <BotaoDialogo rotulo="Registrar resposta da AKF" titulo={`Resposta da AKF à nº ${numero}`} confirmar="Registrar"
      descricao="Registre o que a AKF respondeu. Custas: só o valor que a AKF informou (o Neo Admin não calcula encargos)."
      aoAbrir={() => { setResposta("aprovada"); setObs(""); setCustas(""); }}
      executar={() => registrarResposta({ id, resposta, obs, custas: custas.trim() === "" ? null : reais(custas) })}
      campos={<>
        <div className="flex gap-4 text-sm">
          <label className="flex items-center gap-1.5"><input type="radio" name="akf-resposta" checked={resposta === "aprovada"} onChange={() => setResposta("aprovada")} /> Aprovada</label>
          <label className="flex items-center gap-1.5"><input type="radio" name="akf-resposta" checked={resposta === "recusada"} onChange={() => setResposta("recusada")} /> Recusada</label>
        </div>
        {resposta === "aprovada" && (
          <Campo id="akf-custas" rotulo="Custas informadas pela AKF (opcional)">
            <Input id="akf-custas" value={custas} onChange={(e) => setCustas(e.target.value)} inputMode="decimal" placeholder="ex.: 1.411,78" className="w-40" />
          </Campo>
        )}
        <Campo id="akf-resposta-obs" rotulo={resposta === "recusada" ? "O que a AKF respondeu (obrigatório)" : "Observação (opcional)"}>
          <Textarea id="akf-resposta-obs" value={obs} onChange={(e) => setObs(e.target.value)} maxLength={1000} rows={3} />
        </Campo>
      </>} />
  );
}

export function BotaoConcluir({ id, numero }: { id: string; numero: number }) {
  const [justificativa, setJustificativa] = useState("");
  return (
    <BotaoDialogo rotulo="Concluir" titulo={`Concluir a nº ${numero}`} confirmar="Concluir"
      descricao="Use quando o resultado já foi confirmado (ex.: novo vencimento conferido na planilha da AKF). A prorrogação de título inteiro se conclui sozinha quando o Consistem trouxer o vencimento."
      aoAbrir={() => setJustificativa("")} executar={() => concluirOperacao({ id, justificativa })}
      campos={<Campo id="akf-conclusao" rotulo="O que confirmou o resultado"><Textarea id="akf-conclusao" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} maxLength={500} rows={3} /></Campo>} />
  );
}

export function BotaoRepasseRealizado({ id, numero, hoje, valorSugerido, temComprovante }: { id: string; numero: number; hoje: string; valorSugerido: string; temComprovante: boolean }) {
  const [data, setData] = useState(hoje);
  const [valor, setValor] = useState(valorSugerido);
  const [justificativa, setJustificativa] = useState("");
  return (
    <BotaoDialogo rotulo="Registrar transferência" titulo={`Transferência do repasse nº ${numero}`} confirmar="Registrar transferência" variante="default"
      descricao={`O Neo Admin não faz transferência: registre a que foi feita. ${temComprovante ? "O comprovante já está anexado." : "Anexe o comprovante antes, ou explique por que não há."} Com o e-mail enviado, o repasse se conclui e os recebimentos ficam como repassados.`}
      aoAbrir={() => { setData(hoje); setValor(valorSugerido); setJustificativa(""); }}
      executar={() => registrarRepasseRealizado({ id, data, valor: reais(valor), justificativa })}
      campos={<>
        <Campo id="akf-rp-data" rotulo="Data da transferência"><Input id="akf-rp-data" type="date" value={data} onChange={(e) => setData(e.target.value)} className="w-44" /></Campo>
        <Campo id="akf-rp-valor" rotulo="Valor transferido"><Input id="akf-rp-valor" value={valor} onChange={(e) => setValor(e.target.value)} inputMode="decimal" className="w-44" /></Campo>
        <Campo id="akf-rp-just" rotulo="Justificativa (diferença de valor ou falta de comprovante)">
          <Textarea id="akf-rp-just" value={justificativa} onChange={(e) => setJustificativa(e.target.value)} maxLength={500} rows={2} />
        </Campo>
      </>} />
  );
}

/** Cancelar com motivo (obrigatório; fica no histórico de cada título). */
export function BotaoCancelar({ id, numero }: { id: string; numero: number }) {
  const [motivo, setMotivo] = useState("");
  return (
    <BotaoDialogo rotulo="Cancelar" titulo={`Cancelar a nº ${numero}`} confirmar="Cancelar operação" varianteConfirmar="destructive"
      descricao="Os títulos (ou recebimentos) voltam a ficar disponíveis. O registro continua no histórico com o motivo. Se o rascunho já estiver no Gmail, apague-o por lá."
      aoAbrir={() => setMotivo("")} executar={() => cancelarOperacao({ id, motivo })}
      campos={<Campo id="akf-motivo" rotulo="Motivo"><Input id="akf-motivo" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} placeholder="Ex.: a AKF não operou; refazer com outros títulos" /></Campo>} />
  );
}

/** "Excluir da lista": só para operação cancelada e só gestor. Some das telas, mas fica gravada (nada é apagado). */
export function BotaoExcluir({ id, numero }: { id: string; numero: number }) {
  const router = useRouter();
  const [motivo, setMotivo] = useState("");
  return (
    <BotaoDialogo rotulo="Excluir da lista" titulo={`Excluir a nº ${numero} da lista`} confirmar="Excluir da lista" variante="destructive" varianteConfirmar="destructive"
      descricao="Ela some do histórico e das telas. O registro continua guardado no banco com quem excluiu, quando e o motivo."
      aoAbrir={() => setMotivo("")}
      executar={async () => {
        const r = await excluirOperacao({ id, motivo });
        if (r.ok) router.push(`${ROTA_AKF}/comunicacoes`);
        return r;
      }}
      campos={<Campo id="akf-motivo-exclusao" rotulo="Motivo (opcional)"><Input id="akf-motivo-exclusao" value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} /></Campo>} />
  );
}

/** Anexar arquivo à operação (vai no rascunho do Gmail enquanto em montagem). */
export function EnviarAnexo({ id, tipoPadrao }: { id: string; tipoPadrao: "comprovante" | "nota_fiscal" | "boleto" | "outro" }) {
  const router = useRouter();
  const [pendente, iniciar] = useTransition();
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      action={(formData) => iniciar(async () => {
        formData.set("id", id);
        const r = await anexarArquivo(formData);
        if (r.ok) {
          toast.success(r.aviso);
          router.refresh();
        } else {
          toast.error(r.erro);
        }
      })}
    >
      <select name="tipo" defaultValue={tipoPadrao} aria-label="Tipo do anexo" className="h-9 rounded-md border bg-background px-2 text-sm">
        <option value="comprovante">Comprovante</option>
        <option value="nota_fiscal">Nota fiscal</option>
        <option value="boleto">Boleto</option>
        <option value="outro">Outro</option>
      </select>
      <Input name="arquivo" type="file" accept=".pdf,.png,.jpg,.jpeg" required aria-label="Arquivo" className="w-72" />
      <Button type="submit" variant="outline" size="sm" disabled={pendente}>{pendente ? "Enviando…" : "Anexar"}</Button>
    </form>
  );
}
