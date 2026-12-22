"use client";

import { Pencil } from "lucide-react";
import { DialogoFormulario } from "@/components/formularios/dialogo-formulario";
import { NATUREZAS_ENCARGO, ROTULO_NATUREZA_ENCARGO, type ContasEncargos } from "@/lib/modulos/financeiro/cartao/lancamento-encargos";
import type { ContaFluxo } from "@/lib/modulos/financeiro/cartao/listas";
import { salvarContasEncargos } from "../acoes";
import { CampoContaFluxo } from "../listas";

/** Conta de fluxo por natureza de encargo, a mesma para todos os cartões (financeiro.cartao.contas_encargos, 0194). */
export function DialogoContasEncargos({ contas, contasFluxo }: { contas: ContasEncargos; contasFluxo: ContaFluxo[] }) {
  return (
    <DialogoFormulario
      titulo="Contas dos encargos"
      descricao="Conta de fluxo de caixa de cada tipo de encargo da fatura, a mesma para todos os cartões. Vale para os próximos lançamentos."
      botao={<><Pencil /> Editar contas</>}
      variante="ghost"
      tamanho="sm"
      mensagemSucesso="Contas dos encargos atualizadas."
      acao={salvarContasEncargos}
    >
      {NATUREZAS_ENCARGO.map((n) => (
        <CampoContaFluxo key={n} rotulo={ROTULO_NATUREZA_ENCARGO[n]} contas={contasFluxo} prefixo={`${n}_`} grupo={contas[n]?.grupoContaFluxoCaixa} conta={contas[n]?.contaFluxoCaixa} />
      ))}
    </DialogoFormulario>
  );
}
