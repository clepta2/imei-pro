// imei-pro-api — API pública de validação de IMEI e geração de IMEI de teste.
// Sem chave obrigatória. Rota pública só leitura: nada é gravado.
// Validação estrutural local (dígitos + Luhn + TAC).
// Marca/modelo/variantes: base própria de TAC no Supabase próprio (277.523 registros,
// montada em 2026-12-16 a partir da base pública tac-database, licença
// MIT). Osmocom TAC Database (CC-BY-SA v3.0) é só reserva, consultada na
// origem para TAC fora da base própria, com atribuição e licença.
// Sem registro na fonte, volta null com o motivo — nunca inventa dado.
// Resposta em duas camadas: `mensagem` simples para a pessoa, com o próximo
// passo, e o detalhe técnico em `evidencia` (observado, derivado, inferência,
// desconhecido e limitações) e `detalhe`. Erro traz também `proximoPasso`.

const VERSAO = "1.7.0";
const ATUALIZADO_EM = "2026-12-18";
const CATALOGO_URL = "https://ponteshub.com.br/";
const LIMITE_POR_MINUTO = 60;

// Fonte pública de TAC (consultada na origem, não copiada para o repo).
const FONTE_TAC = {
  nome: "Osmocom TAC Database",
  url: "http://tacdb.osmocom.org/",
  csv: "http://tacdb.osmocom.org/export/tacdb.csv",
  licenca: "CC-BY-SA v3.0",
  atribuicao: "Dados de marca/modelo: Osmocom TAC Database (tacdb.osmocom.org), CC-BY-SA v3.0.",
};

// Registro local mínimo, só para o TAC de exemplo da literatura técnica
// (não é aparelho comercial). Todo o resto vem da fonte pública acima.
const BASE_TAC = {
  "49015420": {
    fabricante: null,
    modelo: null,
    observacao: "TAC do IMEI de exemplo clássico da literatura técnica (49-015420-323751-8). Não corresponde a um aparelho comercial identificado nesta base.",
    fonte: "exemplo público de estrutura do IMEI (GSMA/Wikipedia)",
  },
};

// Reporting Body Identifier: 2 primeiros dígitos do TAC, alocados pela GSMA.
// Só os códigos públicos mais conhecidos; código fora da lista volta sem nome.
const REPORTING_BODIES = {
  "00": "Reservado para testes",
  "01": "PTCRB (Estados Unidos)",
  "35": "BABT (Reino Unido)",
  "44": "BABT (Reino Unido)",
  "86": "TAF (China)",
  "99": "Global Hexadecimal Administrator (GHA)",
};


// Consulta oficial de bloqueio/restrição: esta API não consulta. Só aponta
// os canais oficiais para a pessoa consultar o IMEI completo lá.
// Link simples, sem IMEI na URL: nenhum canal oficial documenta pré-preencher.
const CONSULTA_OFICIAL = {
  bloqueio: "desconhecido",
  observacao:
    "Esta API não consulta bloqueio, roubo ou restrição e não promete resultado. Para saber, consulte o IMEI completo de 15 dígitos em um canal oficial.",
  instrucao:
    "Aparelho com dois chips (dual SIM) tem um IMEI para cada chip: consulte cada IMEI separadamente nos canais oficiais.",
  canais: [
    {
      nome: "Celular Legal (Anatel)",
      url: "https://www.gov.br/anatel/pt-br/assuntos/celular-legal/consulte-sua-situacao",
      uso: "Consultar a situação do aparelho pelo IMEI no canal oficial da Anatel.",
    },
    {
      nome: "Celular Seguro (Ministério da Justiça e Segurança Pública)",
      url: "https://celularseguro.mj.gov.br/",
      uso: "Consultar se o IMEI tem restrição por roubo, furto ou extravio; pode pedir login gov.br.",
    },
  ],
};

const hits = new Map(); // ip -> { janela, contagem } (por isolate)

function antiabuso(request) {
  const ip = request.headers.get("cf-connecting-ip") || "sem-ip";
  const janela = Math.floor(Date.now() / 60000);
  const atual = hits.get(ip);
  if (!atual || atual.janela !== janela) {
    hits.set(ip, { janela, contagem: 1 });
    if (hits.size > 5000) hits.clear();
    return { bloqueado: false, restante: LIMITE_POR_MINUTO - 1 };
  }
  atual.contagem += 1;
  return {
    bloqueado: atual.contagem > LIMITE_POR_MINUTO,
    restante: Math.max(0, LIMITE_POR_MINUTO - atual.contagem),
  };
}

const HEADERS_SEGURANCA = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "strict-origin-when-cross-origin",
  "x-frame-options": "SAMEORIGIN",
  "permissions-policy": "camera=(), microphone=(), geolocation=()",
  "cross-origin-resource-policy": "cross-origin",
};

function json(dados, status = 200, extra = {}) {
  const corpo = { versao: VERSAO, atualizadoEm: ATUALIZADO_EM, ...dados };
  return new Response(JSON.stringify(corpo, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
      ...HEADERS_SEGURANCA,
      ...extra,
    },
  });
}

function evidencia({ observado = [], derivado = [], inferencia = [], desconhecido = [], limitacoes = [] } = {}) {
  return { observado, derivado, inferencia, desconhecido, limitacoes };
}

function detalheTecnico(rota, parametrosAceitos = []) {
  return { versao: VERSAO, rota, parametrosAceitos, semChave: true, somenteLeitura: true };
}

const LIMITACOES_IMEI = [
  "Validação estrutural local: dígitos, Luhn e TAC. Não consulta bloqueio, roubo nem operadora.",
  "Marca, modelo e variantes vêm de base pública colaborativa e podem estar desatualizados ou faltar para modelos recentes.",
];

function erro(status, codigo, mensagem, extra = {}, opcoes = {}) {
  return json(
    {
      ok: false,
      erro: codigo,
      mensagem,
      proximoPasso:
        opcoes.proximoPasso || "Confira o endereço e tente de novo. Os exemplos estão na página inicial (/).",
      evidencia: evidencia(
        opcoes.evidencia || {
          observado: [`pedido recusado (${codigo})`],
          derivado: ["nada foi gravado nem alterado"],
          desconhecido: ["o resultado da validação não foi calculado"],
          limitacoes: LIMITACOES_IMEI,
        }
      ),
      detalhe: detalheTecnico(opcoes.rota || "", opcoes.parametrosAceitos || []),
      semChave: true,
    },
    status,
    extra
  );
}

// Leitura em linguagem simples + evidência, a partir do resultado já calculado.
function leituraSerial(r, rota) {
  const observado = [`entrada recebida: ${r.entrada}`];
  if (r.serial) observado.push(`serial lido: ${r.serial}`);
  const derivado = r.valido ? [`formato com ${r.comprimento} caracteres, dentro do tamanho esperado`] : [];
  const inferencia = r.formatoProvavel
    ? [`formato provável: ${r.formatoProvavel} (não é confirmação de fabricante)`]
    : [];
  const mensagem = r.valido
    ? "O número de série tem formato válido. Próximo passo: confira marca e modelo no aparelho ou na nota, porque o serial sozinho não traz essas informações aqui."
    : `Não conferiu: ${r.motivo} Próximo passo: confira o serial na etiqueta ou nas configurações do aparelho e tente de novo.`;
  return {
    ...r,
    mensagem,
    evidencia: evidencia({
      observado,
      derivado,
      inferencia,
      desconhecido: ["marca e modelo do aparelho", "garantia", "bloqueio ou roubo"],
      limitacoes: [
        "Serial não tem dígito verificador público nem base aberta ligando serial a modelo, garantia ou bloqueio: aqui só o formato é conferido.",
      ],
    }),
    detalhe: detalheTecnico(rota, ["serial"]),
  };
}

function leituraImei(r, rota) {
  if (r.tipo === "Número de série") return leituraSerial(r, rota);
  const observado = [`entrada recebida: ${r.entrada}`];
  if (r.tipo) observado.push(`tipo reconhecido: ${r.tipo}`);
  if (r.tac) observado.push(`TAC recebido: ${r.tac}`);
  if (r.imei) observado.push(`dígitos do IMEI: ${r.imei}`);
  if (r.imei && r.serial) observado.push(`parte serial do IMEI: ${r.serial}`);
  if (r.meid) observado.push(`MEID recebido: ${r.meid}`);
  if (r.eid) observado.push(`EID recebido: ${r.eid}`);
  if (r.iccid) observado.push(`ICCID recebido: ${r.iccid}`);
  if (r.imeisv) observado.push(`IMEISV recebido: ${r.imeisv}`);
  const derivado = [];
  if (r.luhn) derivado.push(`dígito verificador (Luhn): ${r.luhn}`);
  if (r.mod97) derivado.push(`dígitos de conferência (MOD 97-10): ${r.mod97}`);
  if (r.digitoVerificadorCalculado) derivado.push(`dígito verificador calculado: ${r.digitoVerificadorCalculado}`);
  if (r.reportingBody?.nome) derivado.push(`reporting body ${r.reportingBody.codigo}: ${r.reportingBody.nome}`);
  if (r.marca || r.modelo)
    derivado.push(`consulta de TAC na base pública: ${[r.marca, r.modelo].filter(Boolean).join(" ")}`);
  if (r.variantes?.length) derivado.push(`variantes que constam na base pública: ${r.variantes.join(", ")}`);
  const inferencia = r.luhn === "não confere" ? ["provável erro de digitação em algum dígito"] : [];
  const desconhecido = ["bloqueio ou roubo do aparelho", "se o aparelho existe ou está ativo"];
  if (r.tac && !r.marca && !r.modelo)
    desconhecido.push("marca e modelo (não constam na base pública consultada)");
  if (r.tac && !r.variantes?.length) desconhecido.push("variante e armazenamento exatos do aparelho");
  let mensagem;
  if (r.valido && r.tipo?.startsWith("MEID"))
    mensagem =
      "Isso é um MEID, não um IMEI, e o formato confere. Próximo passo: se o aparelho tem IMEI, valide o IMEI para ver marca e modelo; bloqueio não é consultado aqui.";
  else if (r.valido && r.tipo?.startsWith("EID"))
    mensagem =
      "Isso é o EID do eSIM, não o IMEI do aparelho, e os dígitos de conferência conferem. Próximo passo: para identificar o aparelho, valide o IMEI.";
  else if (r.valido && r.tipo?.startsWith("ICCID"))
    mensagem =
      "Isso é o ICCID do chip, não o IMEI do aparelho, e o dígito verificador confere. Próximo passo: para identificar o aparelho, valide o IMEI; o ICCID não diz se o chip está ativo.";
  else if (r.valido && r.tipo?.startsWith("IMEISV"))
    mensagem =
      "O IMEISV confere na estrutura. Próximo passo: confira marca e modelo no aparelho antes de gravar, porque bloqueio e roubo não são consultados aqui.";
  else if (r.valido && (r.marca || r.modelo))
    mensagem =
      "O IMEI confere na estrutura e o TAC consta na base pública. Próximo passo: confira marca e modelo no aparelho antes de gravar, porque bloqueio e roubo não são consultados aqui.";
  else if (r.valido)
    mensagem =
      "O IMEI confere na estrutura, mas marca e modelo não constam na base pública. Próximo passo: confira marca e modelo no aparelho antes de gravar; bloqueio e roubo não são consultados aqui.";
  else if (r.imeiCompleto)
    mensagem =
      "Faltava o dígito verificador, e ele foi calculado na resposta. Próximo passo: confira os 14 dígitos na etiqueta; se estiverem certos, use o IMEI completo mostrado.";
  else
    mensagem = `Não conferiu: ${r.motivo || "formato não reconhecido."} Próximo passo: confira os dígitos na etiqueta ou na caixa e tente de novo.`;
  return {
    ...r,
    consultaOficial: CONSULTA_OFICIAL,
    mensagem,
    evidencia: evidencia({
      observado, derivado, inferencia, desconhecido,
      limitacoes: r.tipo?.startsWith("EID") || r.tipo?.startsWith("ICCID")
        ? ["Validade aqui é só estrutural (tamanho, prefixo e dígito de conferência). Não prova que o chip ou eSIM existe, está ativo ou pertence a alguma operadora, e o número não é armazenado."]
        : LIMITACOES_IMEI,
    }),
    detalhe: detalheTecnico(rota, ["imei", "serial", "eid", "iccid", "imeisv"]),
  };
}

function leituraTac(r, rota) {
  const observado = [`TAC recebido: ${r.tac}`];
  const derivado = [];
  if (r.reportingBody?.nome) derivado.push(`reporting body ${r.reportingBody.codigo}: ${r.reportingBody.nome}`);
  if (r.marca || r.modelo)
    derivado.push(`consulta de TAC na base pública: ${[r.marca, r.modelo].filter(Boolean).join(" ")}`);
  if (r.variantes?.length) derivado.push(`variantes que constam na base pública: ${r.variantes.join(", ")}`);
  const desconhecido = [
    "qual aparelho individual é (TAC identifica o modelo, não o aparelho)",
    "bloqueio ou roubo de qualquer aparelho",
  ];
  if (!r.marca && !r.modelo) desconhecido.push("marca e modelo (não constam na base pública consultada)");
  if (!r.variantes?.length) desconhecido.push("variante e armazenamento exatos");
  const mensagem =
    r.marca || r.modelo
      ? "Esse TAC consta na base pública. Próximo passo: confira marca e modelo no aparelho antes de gravar, porque a base colaborativa pode estar desatualizada."
      : "Esse TAC não consta na base pública, então marca e modelo voltaram vazios em vez de inventados. Próximo passo: confira marca e modelo no aparelho ou na caixa.";
  return {
    ...r,
    consultaOficial: {
      ...CONSULTA_OFICIAL,
      observacao:
        "TAC sozinho não identifica um aparelho e esta API não consulta bloqueio, roubo ou restrição. Para saber, consulte o IMEI completo de 15 dígitos do aparelho em um canal oficial.",
    },
    mensagem,
    evidencia: evidencia({ observado, derivado, desconhecido, limitacoes: LIMITACOES_IMEI }),
    detalhe: detalheTecnico(rota, ["tac"]),
  };
}

export function digitoVerificador(imei14) {
  let soma = 0;
  for (let i = 0; i < 14; i++) {
    let d = Number(imei14[i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    soma += d;
  }
  return String((10 - (soma % 10)) % 10);
}

function luhnValido(imei15) {
  return digitoVerificador(imei15.slice(0, 14)) === imei15[14];
}

function formatar(imei) {
  if (imei.length === 15) return `${imei.slice(0, 2)}-${imei.slice(2, 8)}-${imei.slice(8, 14)}-${imei[14]}`;
  if (imei.length === 16) return `${imei.slice(0, 2)}-${imei.slice(2, 8)}-${imei.slice(8, 14)}-${imei.slice(14)}`;
  return imei;
}

function infoTac(tac) {
  const rb = tac.slice(0, 2);
  const registro = BASE_TAC[tac] || null;
  return {
    tac,
    reportingBody: { codigo: rb, nome: REPORTING_BODIES[rb] || null },
    marca: registro ? registro.fabricante : null,
    fabricante: registro ? registro.fabricante : null,
    modelo: registro ? registro.modelo : null,
    variante: null,
    variantes: [],
    fonteFabricante: registro ? registro.fonte : null,
    observacao: registro
      ? registro.observacao
      : "Marca/modelo são consultados na fonte pública de TAC; sem registro lá, voltam null. Nada é inventado.",
  };
}

// --- Consulta à base pública de TAC (na fonte, com cache) ---
// Implementação própria: baixa o CSV público com cache de borda (24h),
// localiza as linhas do TAC por busca textual e interpreta só esses
// registros (CSV com aspas e quebras de linha dentro de campo).
// Nenhum dado da base é gravado neste repositório.
let csvTacCache = { texto: null, expiraEm: 0, promessa: null };

async function baixarCsvTac() {
  const agora = Date.now();
  if (csvTacCache.texto && csvTacCache.expiraEm > agora) return csvTacCache.texto;
  if (csvTacCache.promessa) return csvTacCache.promessa;
  csvTacCache.promessa = (async () => {
    const r = await fetch(FONTE_TAC.csv, {
      headers: { accept: "text/csv" },
      cf: { cacheTtl: 86400, cacheEverything: true },
    });
    if (!r.ok) throw new Error(`fonte TAC respondeu ${r.status}`);
    const texto = await r.text();
    if (!texto.includes("CC-BY-SA")) throw new Error("CSV da fonte sem o aviso de licença esperado");
    csvTacCache = { texto, expiraEm: Date.now() + 86400000, promessa: null };
    return texto;
  })();
  try {
    return await csvTacCache.promessa;
  } catch (e) {
    csvTacCache.promessa = null;
    if (csvTacCache.texto) return csvTacCache.texto; // cache velho é melhor que nada
    throw e;
  }
}

// Interpreta um registro CSV a partir de `inicio` (aspas, vírgulas e
// quebras de linha dentro de campo entre aspas). Devolve os campos.
export function lerRegistroCsv(texto, inicio) {
  const campos = [];
  let campo = "";
  let emAspas = false;
  for (let i = inicio; i < texto.length; i++) {
    const c = texto[i];
    if (emAspas) {
      if (c === '"') {
        if (texto[i + 1] === '"') { campo += '"'; i++; }
        else emAspas = false;
      } else campo += c;
    } else if (c === '"' && campo === "") {
      emAspas = true;
    } else if (c === ",") {
      campos.push(campo.trim());
      campo = "";
    } else if (c === "\n") {
      campos.push(campo.trim());
      return campos;
    } else if (c !== "\r") {
      campo += c;
    }
  }
  campos.push(campo.trim());
  return campos;
}

// Colunas do CSV público: tac, marca, modelo, contribuidor, comentário,
// gsmarena (modelo), gsmarena (marca), nomes alternativos/variantes.
export function buscarTacNoCsv(texto, tac) {
  const agulha = `\n${tac},`;
  const achados = [];
  let pos = texto.indexOf(agulha);
  while (pos !== -1 && achados.length < 5) {
    const campos = lerRegistroCsv(texto, pos + 1);
    if (campos[0] === tac) {
      const variantes = (campos[7] || "")
        .split(",")
        .map((v) => v.replace(/\s+/g, " ").trim())
        .filter(Boolean);
      achados.push({ marca: campos[1] || null, modelo: campos[2] || null, variantes });
    }
    pos = texto.indexOf(agulha, pos + agulha.length);
  }
  if (!achados.length) return null;
  const variantes = [...new Set(achados.flatMap((a) => a.variantes))];
  return { marca: achados[0].marca, modelo: achados[0].modelo, variantes };
}

// Base própria de TAC (Supabase próprio, tabela imei_tac, 277.523 registros,
// montada em 2026-12-16 a partir da base pública tac-database, licença MIT,
// com limpeza e deduplicação nossas). Consulta ao PostgREST do projeto
// próprio com a chave publishable (só leitura, RLS de SELECT). Osmocom
// abaixo é só reserva para TAC fora da base própria.
export function interpretarSpecs(brand, specs) {
  const partes = String(specs || "").split(",").map((x) => x.trim()).filter(Boolean);
  const modelo = partes[0] || null;
  const variantes = partes.slice(1);
  const gb = String(specs || "").match(/(\d{1,4})\s?GB/i);
  return {
    marca: brand || null,
    modelo,
    variante: variantes[0] || null,
    variantes,
    armazenamento: gb ? `${gb[1]}GB (indicado na variante da base)` : null,
  };
}

async function buscarTacBasePropria(env, tac) {
  const base = env?.SUPABASE_URL || "https://naobzjvkupgpyjbmyhex.supabase.co";
  const chave = env?.SUPABASE_PUBLISHABLE_KEY;
  if (!chave) return null;
  const url = `${String(base).replace(/\/$/, "")}/rest/v1/imei_tac?tac=eq.${encodeURIComponent(tac)}&select=brand,specs`;
  const resp = await fetch(url, {
    headers: { apikey: chave, Authorization: `Bearer ${chave}`, Accept: "application/json" },
  });
  if (!resp.ok) return null;
  const linhas = await resp.json().catch(() => null);
  const reg = Array.isArray(linhas) ? linhas[0] : null;
  if (!reg) return null;
  return interpretarSpecs(reg.brand, reg.specs);
}

async function enriquecerComTac(resultado, env) {
  const tac = resultado?.tac;
  if (!tac || !/^\d{8}$/.test(tac) || BASE_TAC[tac]) return resultado;
  try {
    const proprio = await buscarTacBasePropria(env, tac).catch(() => null);
    if (proprio && (proprio.marca || proprio.modelo)) {
      return {
        ...resultado,
        marca: proprio.marca,
        fabricante: proprio.marca,
        modelo: proprio.modelo,
        variante: proprio.variante,
        variantes: proprio.variantes,
        armazenamento: proprio.armazenamento,
        fonteFabricante: "Base própria de TAC (277.523 registros, atualizada em 2026-12-16, a partir da base pública tac-database, licença MIT).",
        observacao:
          "Marca/modelo vêm da base própria de TAC. Variante e armazenamento só constam quando a base indica; confira no aparelho antes de gravar na OS. Bloqueio/roubo não são consultados.",
      };
    }
    const achado = buscarTacNoCsv(await baixarCsvTac(), tac);
    if (!achado) {
      return {
        ...resultado,
        observacao: `TAC sem registro na ${FONTE_TAC.nome} (base pública colaborativa, pode não cobrir modelos recentes). Marca/modelo não são inventados.`,
        fonteFabricante: FONTE_TAC.atribuicao,
      };
    }
    return {
      ...resultado,
      marca: achado.marca,
      fabricante: achado.marca,
      modelo: achado.modelo,
      variante: achado.variantes[0] || null,
      variantes: achado.variantes,
      fonteFabricante: FONTE_TAC.atribuicao,
      observacao:
        "Marca/modelo/variantes vêm da base pública colaborativa de TAC (pode estar desatualizada para modelos recentes; variante/armazenamento exatos nem sempre constam). Confira no aparelho antes de gravar na OS.",
    };
  } catch {
    return {
      ...resultado,
      observacao: "Fonte pública de TAC indisponível no momento; marca/modelo voltaram null em vez de inventados. Tente de novo em instantes.",
    };
  }
}



// Identificadores do chip, validação só estrutural e sem armazenar o número.
// EID (eSIM): 32 dígitos, os 2 últimos são dígitos de conferência MOD 97-10
// (regra GSMA): o número inteiro dividido por 97 deixa resto 1. Não é Luhn.
// ICCID (chip físico/eSIM): 19 ou 20 dígitos, começa com 89 (telecomunicações)
// e o último dígito é Luhn (ITU-T E.118). IMEISV: 16 dígitos sem dígito
// verificador, os 2 últimos são a versão do software (SVN).
function limparIdentificador(bruto, rotulos) {
  return String(bruto ?? "")
    .replace(new RegExp("^\\s*(" + rotulos + ")\\s*[:#\\-]?\\s*", "i"), "")
    .replace(/[\s.\-\/*#:()]/g, "")
    .toUpperCase();
}

function restoMod97(digitos) {
  let resto = 0;
  for (const c of digitos) resto = (resto * 10 + Number(c)) % 97;
  return resto;
}

function luhnGenericoValido(digitos) {
  let soma = 0;
  for (let i = 0; i < digitos.length; i++) {
    let d = Number(digitos[digitos.length - 1 - i]);
    if (i % 2 === 1) { d *= 2; if (d > 9) d -= 9; }
    soma += d;
  }
  return soma % 10 === 0;
}

export function validarEid(bruto) {
  const limpo = limparIdentificador(bruto, "eid");
  const base = { entrada: String(bruto ?? ""), semChave: true, tipo: "EID (32 dígitos, eSIM)", eid: limpo || null, serial: null };
  if (!/^\d+$/.test(limpo))
    return { ...base, valido: false, motivo: "EID deve ter só dígitos (rótulo, espaços e hífens são aceitos e removidos)." };
  if (limpo.length !== 32)
    return { ...base, valido: false, motivo: `EID tem 32 dígitos; foram recebidos ${limpo.length}. Confira a digitação.` };
  const resto = restoMod97(limpo);
  const valido = resto === 1;
  return {
    ...base, valido, mod97: valido ? "confere" : "não confere", restoMod97: resto,
    digitosConferencia: limpo.slice(30),
    ...(valido ? {} : { motivo: "Dígitos de conferência do EID (MOD 97-10) não conferem. Provável erro de digitação." }),
    avisos: ["EID identifica o eSIM, não o aparelho. Validade aqui é só estrutural: não prova que o eSIM existe ou está ativo, e o número não é armazenado."],
  };
}

export function validarIccid(bruto) {
  const limpo = limparIdentificador(bruto, "iccid");
  const base = { entrada: String(bruto ?? ""), semChave: true, tipo: "ICCID (19 ou 20 dígitos, chip)", iccid: limpo || null, serial: null };
  if (!/^\d+$/.test(limpo))
    return { ...base, valido: false, motivo: "ICCID deve ter só dígitos (rótulo, espaços e hífens são aceitos e removidos)." };
  if (limpo.length !== 19 && limpo.length !== 20)
    return { ...base, valido: false, motivo: `ICCID tem 19 ou 20 dígitos; foram recebidos ${limpo.length}. Confira a digitação.` };
  if (!limpo.startsWith("89"))
    return { ...base, valido: false, motivo: "ICCID começa com 89 (identificador de telecomunicações). Confira se o número copiado é mesmo o ICCID do chip." };
  const valido = luhnGenericoValido(limpo);
  return {
    ...base, valido, comprimento: limpo.length, prefixo: "89",
    codigoPais: limpo.slice(2, 4),
    luhn: valido ? "confere" : "não confere",
    digitoVerificador: limpo[limpo.length - 1],
    ...(valido ? {} : { motivo: "Dígito verificador do ICCID (Luhn) não confere. Provável erro de digitação." }),
    avisos: ["ICCID identifica o chip, não o aparelho. Validade aqui é só estrutural: não prova que o chip existe, está ativo ou de qual operadora é, e o número não é armazenado."],
  };
}

export function validarImeisv(bruto) {
  const limpo = limparIdentificador(bruto, "imeisv|imei\\s*[12]?");
  const base = { entrada: String(bruto ?? ""), semChave: true, tipo: "IMEISV (16 dígitos, sem dígito verificador)" };
  if (!/^\d+$/.test(limpo))
    return { ...base, valido: false, motivo: "IMEISV deve ter só dígitos (rótulo, espaços e hífens são aceitos e removidos)." };
  if (limpo.length !== 16)
    return { ...base, valido: false, motivo: `IMEISV tem 16 dígitos; foram recebidos ${limpo.length}. IMEI comum tem 15, com dígito verificador.` };
  return {
    ...base, valido: true, imeisv: limpo, imei: limpo, formatado: formatar(limpo),
    serial: limpo.slice(8, 14), svn: limpo.slice(14), versaoSoftware: limpo.slice(14),
    ...infoTac(limpo.slice(0, 8)),
    avisos: ["IMEISV não tem dígito verificador: os 2 últimos dígitos são a versão do software, então erro de digitação não é detectado aqui. Só a estrutura foi conferida."],
  };
}

// Número de série do aparelho (Apple, Samsung etc.): é alfanumérico e NÃO
// é IMEI. Não existe dígito verificador público nem base aberta que ligue
// serial a modelo/garantia, então aqui só o formato é conferido — marca e
// modelo voltam null em vez de inventados.
export function validarSerial(bruto) {
  const entrada = String(bruto ?? "");
  const limpo = entrada
    .replace(/^\s*(serial(?:\s*number)?|n[úu]mero\s+de\s+s[ée]rie|s\/n)\s*[:#\-]?\s*/i, "")
    .replace(/[\s.\-\/]/g, "")
    .toUpperCase();
  const base = { entrada, semChave: true, tipo: "Número de série", serial: limpo || null };
  if (!limpo) return { ...base, valido: false, motivo: "Serial vazio. Envie ?serial= com o número de série do aparelho." };
  if (!/^[A-Z0-9]+$/.test(limpo))
    return { ...base, valido: false, motivo: "Serial deve ter só letras e números (espaços, hífens e barras são aceitos e removidos)." };
  if (/^\d{15}$/.test(limpo) || /^\d{16}$/.test(limpo))
    return { ...base, valido: false, motivo: "Isso tem formato de IMEI/IMEISV, não de serial. Use /api/validar?imei= ou /api/imeisv/." };
  if (limpo.length < 8 || limpo.length > 20)
    return { ...base, valido: false, motivo: `Serial de aparelho costuma ter de 8 a 20 caracteres; foram recebidos ${limpo.length}. Confira a digitação.` };
  if (/^(.)\1+$/.test(limpo))
    return { ...base, valido: false, motivo: "Serial com um único caractere repetido não é um serial real." };
  let formatoProvavel = "genérico (fabricante não identificado só pelo formato)";
  if (/^[A-Z0-9]{10}$/.test(limpo) || /^[A-Z0-9]{12}$/.test(limpo))
    formatoProvavel = "compatível com serial Apple (10 ou 12 caracteres) ou de outro fabricante";
  if (/^R[A-Z0-9]{10}$/.test(limpo))
    formatoProvavel = "compatível com serial Samsung (11 caracteres começando com R) ou de outro fabricante";
  return {
    ...base,
    valido: true,
    validoFormato: true,
    comprimento: limpo.length,
    contemLetras: /[A-Z]/.test(limpo),
    formatoProvavel,
    marca: null,
    fabricante: null,
    modelo: null,
    avisos: [
      "Serial válido aqui é só formato: não há dígito verificador público de serial e nenhuma base aberta liga serial a modelo, garantia ou bloqueio. Confira marca/modelo no aparelho ou na nota.",
    ],
  };
}

export function validarImei(bruto) {
  // Aceita o que a pessoa cola da etiqueta/caixa: rótulo ("IMEI:", "IMEI1"),
  // barras do formato antigo (49/015420/323751/8), espaços, hífens e pontos.
  const semRotulo = String(bruto ?? "").replace(
    /^\s*(imei\s*[12]?|meid|eid|iccid|imeisv)\s*[:#\-]?\s*/i,
    ""
  );
  const limpo = semRotulo.replace(/[\s.\-\/*#:()]/g, "").toUpperCase();
  const base = { entrada: String(bruto ?? ""), semChave: true };
  if (!limpo) return { ...base, valido: false, motivo: "IMEI vazio. Envie ?imei= com 15 dígitos." };
  if (!/^\d+$/.test(limpo)) {
    // MEID (CDMA): 14 caracteres hexadecimais, pode ter letra de A a F.
    if (/^[0-9A-F]{14}$/.test(limpo) && /[A-F]/.test(limpo))
      return {
        ...base, valido: true, tipo: "MEID (14 caracteres hexadecimais)", meid: limpo,
        serial: limpo.slice(8),
        tac: null, marca: null, fabricante: null, modelo: null, variante: null, variantes: [],
        fonteFabricante: null,
        avisos: ["MEID não é IMEI: a estrutura hexadecimal foi conferida, sem consulta a fabricante ou bloqueio."],
      };
    // Serial colado no campo do IMEI: detecta e valida como serial,
    // em vez de só dizer "inválido".
    if (/^[A-Z0-9]{8,13}$/.test(limpo) && /[A-Z]/.test(limpo))
      return { ...validarSerial(bruto), detectadoComo: "número de série (não é IMEI)" };
    return {
      ...base, valido: false,
      motivo: "IMEI deve ter só dígitos (rótulo, espaços, hífens, pontos e barras são aceitos e removidos). Se isso é o número de série, use /api/serial/SEU-SERIAL.",
    };
  }
  if (limpo.length === 32) return { ...validarEid(bruto), entrada: base.entrada };
  if (limpo.length === 19 || limpo.length === 20)
    return { ...validarIccid(bruto), entrada: base.entrada };

  if (limpo.length === 14) {
    const dv = digitoVerificador(limpo);
    return {
      ...base,
      valido: false,
      tipo: "IMEI sem dígito verificador (14 dígitos)",
      imei14: limpo,
      serial: limpo.slice(8, 14),
      digitoVerificadorCalculado: dv,
      imeiCompleto: limpo + dv,
      ...infoTac(limpo.slice(0, 8)),
      motivo: "Faltava o dígito verificador; ele foi calculado. Confira se os 14 dígitos estão certos.",
    };
  }
  if (limpo.length === 16) return { ...validarImeisv(bruto), entrada: base.entrada };
  if (limpo.length !== 15)
    return {
      ...base,
      valido: false,
      motivo: `IMEI tem 15 dígitos (16 no IMEISV, 19 ou 20 no ICCID, 32 no EID); foram recebidos ${limpo.length}.`,
    };

  const esperado = digitoVerificador(limpo.slice(0, 14));
  const valido = luhnValido(limpo);
  return {
    ...base,
    valido,
    tipo: "IMEI (15 dígitos)",
    imei: limpo,
    formatado: formatar(limpo),
    serial: limpo.slice(8, 14),
    digitoVerificador: limpo[14],
    digitoVerificadorEsperado: esperado,
    luhn: valido ? "confere" : "não confere",
    ...infoTac(limpo.slice(0, 8)),
    ...(valido ? {} : { motivo: "Dígito verificador (Luhn) não confere. Provável erro de digitação." }),
    avisos: [
      "Validade aqui é só estrutural (dígitos + Luhn). Não prova que o aparelho existe, está ativo ou não está bloqueado/roubado.",
    ],
  };
}

function gerarImeiTeste(tacPedido) {
  let tac;
  if (tacPedido) {
    if (!/^\d{8}$/.test(tacPedido)) return null;
    tac = tacPedido;
  } else {
    // RB 00 é reservado para testes: não colide com TAC de aparelho real.
    tac = "00" + String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
  }
  const serial = String(Math.floor(Math.random() * 1e6)).padStart(6, "0");
  const imei14 = tac + serial;
  const imei = imei14 + digitoVerificador(imei14);
  return {
    imei,
    formatado: formatar(imei),
    tac,
    serial,
    teste: true,
    aviso:
      "IMEI gerado só para teste de sistema/formulário. Não é IMEI atribuído a aparelho real e não deve ser gravado em aparelho nem usado como se fosse real.",
  };
}

const PAGINA_ETAG = "W/\"imei-pagina-49a018a298e3f44e\"";
const PAGINA_HTML = "<!DOCTYPE html>\n<html lang=\"pt-BR\">\n<head>\n<meta charset=\"utf-8\">\n<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n<meta name=\"theme-color\" content=\"#14211f\">\n<title>IMEI Pro - Ponte API</title>\n<meta name=\"description\" content=\"Valida IMEI por dígitos, Luhn e TAC, EID do eSIM, ICCID do chip e IMEISV, e gera IMEI de teste rotulado, sem chave obrigatória. Não consulta bloqueio nem roubo.\">\n<style>\n*{box-sizing:border-box}\n:root{--forest-950:#0a1312;--forest-900:#0e1c19;--forest-850:#142421;--forest-800:#1a2f2b;--mint:#a3e635;--mint-light:#d9f99d;--emerald:#10b981;--ink:#f3f6f4;--muted:#a7b8b1;--subtle:#849690;--line:rgba(255,255,255,.08);--paper:#12201c;--paper2:#16261f;--radius:14px}\nbody{margin:0;font-family:Manrope,\"Plus Jakarta Sans\",\"DM Sans\",-apple-system,BlinkMacSystemFont,\"Segoe UI\",Roboto,sans-serif;background:radial-gradient(1000px 500px at 50% -80px,rgba(163,230,53,.06),transparent 60%),var(--forest-950);color:var(--ink);line-height:1.55}\na{color:var(--mint-light)}\n.app-shell{display:grid;grid-template-columns:260px minmax(0,1fr);min-height:100vh}\n.sidebar{position:sticky;top:0;display:flex;flex-direction:column;height:100vh;padding:24px 16px 18px;background:linear-gradient(180deg,var(--forest-950),var(--forest-900) 50%,var(--forest-850));border-right:1px solid rgba(255,255,255,.07);color:#f3f6f4;overflow-y:auto}\n.brand{display:flex;align-items:center;gap:12px;margin:0 4px 28px;color:inherit;text-decoration:none}\n.brand .mark{width:36px;height:36px;border-radius:10px;background:var(--mint);padding:4px;box-shadow:0 4px 12px rgba(163,230,53,.3);flex:0 0 auto}\n.brand strong{display:block;font-size:20px;font-weight:800;line-height:1.1;letter-spacing:-.02em;color:#fff}\n.brand small{display:inline-block;margin-top:3px;padding:2px 6px;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.08);border-radius:4px;color:var(--mint);font-size:8.5px;font-weight:800;letter-spacing:1.2px}\n.primary-nav{display:grid;gap:3px}\n.primary-nav a{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:10px;color:#cfe0d8;text-decoration:none;font-size:14px;font-weight:600}\n.primary-nav a:hover{background:rgba(255,255,255,.06);color:#fff}\n.primary-nav a.active{background:rgba(163,230,53,.14);color:var(--mint-light)}\n.sidebar-bottom{margin-top:auto;padding-top:18px;display:grid;gap:10px;font-size:12.5px;color:var(--muted)}\n.status-row{display:flex;align-items:center;gap:8px;color:inherit;text-decoration:none}\n.status-dot{flex:0 0 auto;width:7px;height:7px;border-radius:50%;background:#9ac754;box-shadow:0 0 0 3px rgba(154,199,84,.18)}\n.main-area{min-width:0}\n.topbar{position:sticky;top:0;z-index:4;display:flex;min-height:68px;align-items:center;justify-content:space-between;gap:12px;padding:10px 36px;border-bottom:1px solid var(--line);background:rgba(10,19,18,.84);backdrop-filter:blur(16px) saturate(160%)}\n.breadcrumb{display:flex;align-items:center;gap:10px;color:var(--subtle);font-size:12.5px}\n.breadcrumb strong{color:var(--ink)}\n.environment{display:inline-flex;align-items:center;gap:8px;padding:5px 12px;border-radius:999px;background:var(--paper);border:1px solid var(--line);color:#cfe0d8;font-size:11px;font-weight:600;white-space:nowrap}\nmain{max-width:820px;margin:0 auto;padding:28px 24px 48px}\nh1{margin:8px 0 4px;font-size:32px;letter-spacing:-.02em}h2{margin:28px 0 8px;font-size:20px}\ncode,pre{font-family:\"JetBrains Mono\",ui-monospace,SFMono-Regular,Consolas,monospace}\npre{background:var(--forest-900);border:1px solid var(--line);border-radius:12px;padding:14px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-size:13px}\n.card{background:linear-gradient(180deg,var(--paper2),var(--paper));border:1px solid var(--line);border-radius:var(--radius);padding:18px;margin:14px 0;box-shadow:0 6px 18px -3px rgba(0,0,0,.35)}\nlabel{display:block;font-weight:700;margin:10px 0 4px}\ninput{width:100%;padding:11px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:var(--forest-950);color:var(--ink);font-size:16px;text-transform:uppercase}\ninput:focus{outline:2px solid var(--mint);outline-offset:2px}\nbutton{margin-top:14px;padding:11px 20px;border:0;border-radius:999px;background:var(--mint);color:#14211f;font-weight:800;font-size:16px;cursor:pointer}\n.muted{color:var(--muted)}.ok{color:var(--mint)}\nfooter{padding:18px 36px 28px;border-top:1px solid var(--line);color:var(--subtle);font-size:12.5px;text-align:center}\n@media(max-width:820px){\n.app-shell{grid-template-columns:minmax(0,1fr)}\n.sidebar{position:static;height:auto;padding:16px}\n.brand{margin-bottom:14px}\n.primary-nav{display:flex;flex-wrap:wrap}\n.sidebar-bottom{margin-top:14px}\n.topbar{padding:10px 16px}\nmain{padding:20px 16px 40px}\n}\nbutton.secundario{background:transparent;color:var(--mint-light);border:1px solid rgba(163,230,53,.45);margin-left:8px}\nul{line-height:1.9;color:var(--muted);padding-left:20px}\nli code{color:var(--mint-light)}\ncode{overflow-wrap:anywhere}\n.selo{display:inline-block;padding:3px 10px;border-radius:999px;background:rgba(163,230,53,.14);color:var(--mint);font-size:13px;font-weight:700;vertical-align:middle}\n.ponte-seta{font-size:17px;line-height:1}\n</style>\n\n<link rel=\"icon\" type=\"image/svg+xml\" href=\"https://ponteshub.com.br/brand/favicon.svg\" />\n<link rel=\"apple-touch-icon\" href=\"https://ponteshub.com.br/brand/apple-touch-icon.png\" />\n</head>\n<body>\n<div class=\"app-shell\">\n<aside class=\"sidebar\" aria-label=\"Navegação principal\">\n<a class=\"brand\" href=\"https://ponteshub.com.br/#catalogo\" aria-label=\"Ponte API, catálogo\">\n<img class=\"mark\" src=\"https://ponteshub.com.br/brand/ponte-mark.svg\" alt=\"Ponte API Logo\">\n<span><strong>ponte</strong><small>API MARKET</small></span>\n</a>\n<nav class=\"primary-nav\">\n<a href=\"https://ponteshub.com.br/#catalogo\">← Voltar ao catálogo</a>\n<a href=\"https://ponteshub.com.br/#catalogo\">Catálogo</a>\n<a class=\"active\" href=\"https://imei-pro-api.lukbras847.workers.dev/\" aria-current=\"page\">IMEI Pro</a>\n<a href=\"#teste\">Teste aqui</a>\n<a href=\"https://imei-pro-api.lukbras847.workers.dev/health\">Health</a>\n<a href=\"https://ponteshub.com.br/status\">Status</a>\n<a href=\"https://imei-pro-api.lukbras847.workers.dev/fontes\">Fontes</a>\n</nav>\n<div class=\"sidebar-bottom\">\n<a class=\"status-row\" href=\"https://imei-pro-api.lukbras847.workers.dev/health\"><span class=\"status-dot\"></span><span id=\"side-status\">Status medido ao abrir</span></a>\n<div>catálogo público · sem chave</div>\n<div>feito pela Diff Store</div>\n</div>\n</aside>\n<div class=\"main-area\">\n<header class=\"topbar\">\n<div class=\"breadcrumb\"><a href=\"https://ponteshub.com.br/#catalogo\">← Voltar ao catálogo</a><span>/</span><a href=\"https://ponteshub.com.br/#catalogo\">Catálogo</a><span>/</span><strong>IMEI Pro</strong></div>\n<span class=\"environment\">sem chave · só leitura</span>\n</header>\n<main>\n<h1>IMEI Pro <span class=\"selo\">sem chave</span></h1>\n<p class=\"muted\">Confere IMEI, MEID, EID do eSIM, ICCID do chip, IMEISV e número de série pelo formato e pelo dígito de conferência, com TAC e reporting body no IMEI. Também gera IMEI de teste rotulado, para testar formulário e cadastro sem usar número de aparelho real.</p>\n\n<div class=\"card\">\n<h2 style=\"margin-top:0\">Como usar</h2>\n<p>Sem chave. Valide por <code>GET /api/validar?imei=490154203237518</code> ou teste nesta página, em \"Teste aqui\". Cota de 60 pedidos por minuto por IP. Consulte o TAC em <code>GET /api/tac/49015420</code> e o estado em <code>GET /health</code>.</p>\n<ul>\n<li>Validade estrutural: dígitos, tamanho, Luhn e TAC, aceitando colar da etiqueta com rótulo, espaços, hífens e barras.</li>\n<li>Marca, modelo e variantes pelo TAC, quando a base tem o registro. Base própria com 277.523 TACs, montada a partir da base pública tac-database (licença MIT), e reserva na Osmocom TAC Database (CC-BY-SA v3.0, atribuição na resposta), só para TAC fora da base própria.</li>\n<li>IMEI de teste rotulado com <code>teste: true</code>, até 20 por pedido.</li>\n<li>EID com 32 dígitos e conferência MOD 97-10, ICCID com 19 ou 20 dígitos começando com 89 e Luhn, IMEISV com 16 dígitos sem dígito verificador. Validade só estrutural e o número não é armazenado.</li>\n<li>Campo <code>consultaOficial</code> apontando os canais oficiais de bloqueio, sem enviar o IMEI para lugar nenhum.</li>\n</ul>\n<h2>Como não usar</h2>\n<ul>\n<li>Não consulta bloqueio, roubo, restrição, garantia nem operadora. Validade aqui não prova que o aparelho existe ou está ativo.</li>\n<li>Sem registro do TAC na base, marca e modelo voltam <code>null</code> com o motivo. Nada é inventado, e modelo recente pode faltar.</li>\n<li>Serial só confere formato; serial não traz modelo.</li>\n</ul>\n<p class=\"muted\">Bloqueio e restrição só nos canais oficiais, com o IMEI completo de 15 dígitos: <a href=\"https://www.gov.br/anatel/pt-br/assuntos/celular-legal/consulte-sua-situacao\" target=\"_blank\" rel=\"noopener\">Celular Legal (Anatel)</a> e <a href=\"https://celularseguro.mj.gov.br/\" target=\"_blank\" rel=\"noopener\">Celular Seguro</a>. Aparelho com dois chips tem um IMEI para cada chip: consulte cada um separadamente.</p>\n</div>\n\n<h2 id=\"teste\">Teste aqui</h2>\n<div class=\"card\">\n<label for=\"imei\">IMEI, MEID, EID, ICCID, IMEISV ou número de série</label>\n<input id=\"imei\" inputmode=\"numeric\" autocomplete=\"off\" value=\"490154203237518\" aria-describedby=\"ajuda\">\n<p class=\"muted\" id=\"ajuda\">O valor preenchido é o IMEI de exemplo clássico da literatura técnica, não é aparelho real. Não cole IMEI de cliente para testar.</p>\n<button id=\"validar\" type=\"button\">Validar</button>\n<button id=\"gerar\" type=\"button\" class=\"secundario\">Gerar IMEI de teste</button>\n<p id=\"msg\" class=\"muted\" aria-live=\"polite\"></p>\n<pre id=\"saida\" hidden></pre>\n</div>\n\n<h2>Rotas</h2>\n<div class=\"card\">\n<ul>\n<li><code>GET /health</code> — estado da API</li>\n<li><code>GET /api/validar?imei=490154203237518</code> — validar IMEI</li>\n<li><code>GET /api/imei/490154203237518</code> — o mesmo, pela rota</li>\n<li><code>POST /api/validar</code> com <code>{\"imei\":\"...\"}</code> — validar, sem gravar nada</li>\n<li><code>GET /api/validar?imei=...&amp;serial=...</code> — IMEI e serial juntos</li>\n<li><code>GET /api/eid/{eid}</code> — EID do eSIM, 32 dígitos, MOD 97-10</li>\n<li><code>GET /api/iccid/{iccid}</code> — ICCID do chip, 19 ou 20 dígitos, Luhn</li>\n<li><code>GET /api/imeisv/4901542032375101</code> — IMEISV, 16 dígitos, sem dígito verificador</li>\n<li><code>GET /api/serial/A1B2C3D4E5F6</code> — serial, só formato</li>\n<li><code>GET /api/tac/49015420</code> — TAC: marca, modelo e variantes</li>\n<li><code>GET /api/gerar?quantidade=3</code> — IMEI de teste rotulado, máx. 20</li>\n<li><code>GET /openapi.json</code> — descrição OpenAPI</li>\n</ul>\n<pre>curl \"https://imei-pro-api.lukbras847.workers.dev/api/validar?imei=490154203237518\"</pre>\n<p class=\"muted\">Cliente de API que pede JSON na raiz (<code>Accept: application/json</code>) recebe JSON. Esta página aparece para navegador, que pede HTML.</p>\n</div>\n\n<h2>Status e cota</h2>\n<div class=\"card\">\n<p>Status: <span id=\"status\">conferindo em <a href=\"https://imei-pro-api.lukbras847.workers.dev/health\">/health</a>...</span></p>\n<p>Cota deste host: 60 pedidos por minuto por IP, contador por isolate (não é cota global). As respostas trazem <code>X-RateLimit-Limit</code>, <code>X-RateLimit-Remaining</code>, <code>X-RateLimit-Window: 60</code> e <code>X-RateLimit-Scope: per-isolate-ip</code>. Passou da cota, a resposta é 429. Leitura é pública e sem chave obrigatória; escrita e exclusão públicas são recusadas com 405.</p>\n</div>\n</main>\n<footer>© 2026 <strong>Ponte API</strong> • Criado e desenvolvido por <strong>Diff Store</strong></footer>\n</div>\n</div>\n<script>\nvar msg=document.getElementById('msg'),saida=document.getElementById('saida');\nfunction mostrar(url){\n  msg.textContent='Consultando...';\n  fetch(url).then(function(r){return r.json();}).then(function(d){\n    saida.hidden=false;saida.textContent=JSON.stringify(d,null,2);\n    msg.textContent=d.mensagem||'Resposta abaixo.';\n  }).catch(function(){msg.textContent='Não respondeu agora. Tente de novo.';});\n}\ndocument.getElementById('validar').addEventListener('click',function(){\n  var v=document.getElementById('imei').value.trim();\n  if(!v){msg.textContent='Escreva um IMEI ou serial antes de validar.';saida.hidden=true;return;}\n  mostrar('https://imei-pro-api.lukbras847.workers.dev/api/validar?imei='+encodeURIComponent(v));\n});\ndocument.getElementById('gerar').addEventListener('click',function(){mostrar('https://imei-pro-api.lukbras847.workers.dev/api/gerar?quantidade=1');});\nfetch('https://imei-pro-api.lukbras847.workers.dev/health').then(function(r){return r.json();}).then(function(d){\n  document.getElementById('status').innerHTML='<span class=\"ok\">online</span>, versão '+(d.version||'sem versão')+' (<a href=\"https://imei-pro-api.lukbras847.workers.dev/health\">/health</a>)';\n  document.getElementById('side-status').textContent='online · v'+(d.version||'?');\n}).catch(function(){document.getElementById('status').innerHTML='não respondeu agora (<a href=\"https://imei-pro-api.lukbras847.workers.dev/health\">/health</a>)';});\n</script>\n<style>.fab-col{position:fixed;right:18px;bottom:18px;z-index:2147483645;display:flex;flex-direction:column;gap:10px;align-items:flex-end}.fab{width:48px;height:48px;border-radius:50%;background:#a3e635;color:#0e1c19;border:0;font-size:20px;font-weight:800;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.45);display:grid;place-items:center;padding:0}#btnTopo{display:none}.help-panel{display:none;position:fixed;right:18px;bottom:140px;z-index:2147483645;width:min(340px,calc(100vw - 36px));background:#142421;border:1px solid #35544c;border-radius:16px;padding:18px;box-shadow:0 12px 32px rgba(0,0,0,.5);color:#cfe3d8;font-family:sans-serif;text-align:left}.help-panel h2{margin:0 0 8px;font-size:17px;color:#fff}.help-panel p,.help-panel li{line-height:1.55;font-size:14px}.help-panel ul{padding-left:18px;margin:8px 0}.help-panel a{color:#a3e635}</style><div class='help-panel' id='helpPanel' role='dialog' aria-label='Ajuda'><h2>Ajuda</h2><p>Esta página é pública: não precisa de login nem de chave.</p><ul><li>Confere IMEI, MEID, EID, ICCID, IMEISV e serial pelo formato e pelo dígito de conferência. Marca e modelo vêm do TAC, numa base com 277.523 registros atualizada em 16/12/2026; modelo recente pode faltar.</li><li>Validade aqui é só estrutural: não consulta bloqueio, roubo, restrição, garantia nem operadora, e não prova que o aparelho existe. Não cole IMEI de cliente para testar.</li><li>Cota de 60 chamadas por minuto por IP. Exclusão na rota pública retorna 405.</li></ul><p><a href='https://imei-pro-api.lukbras847.workers.dev/health'>Status da API</a> · <a href='https://ponteshub.com.br/'>Catálogo Ponte</a></p></div><div class='fab-col'><button class='fab' id='btnTopo' type='button' aria-label='Voltar ao topo' title='Voltar ao topo'>↑</button><button class='fab' id='btnAjuda' type='button' aria-label='Ajuda' title='Ajuda'>?</button></div><script>const _p=document.getElementById('helpPanel');document.getElementById('btnAjuda').onclick=()=>{_p.style.display=_p.style.display==='block'?'none':'block'};const _t=document.getElementById('btnTopo');const _m=()=>{_t.style.display=scrollY>80?'grid':'none'};addEventListener('scroll',_m,{passive:true});_m();_t.onclick=()=>scrollTo({top:0,behavior:'smooth'});</script>\n</body>\n</html>\n";

function paginaRaiz(request) {
  const headers = {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    etag: PAGINA_ETAG,
    vary: "Accept",
    "x-ratelimit-limit": String(LIMITE_POR_MINUTO),
    "x-ratelimit-window": "60",
    "x-ratelimit-scope": "per-isolate-ip",
    "content-security-policy":
      "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src data: https://ponteshub.com.br; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
    ...HEADERS_SEGURANCA,
  };
  const inm = request.headers.get("if-none-match") || "";
  if (inm.split(",").map((s) => s.trim()).includes(PAGINA_ETAG)) {
    return new Response(null, { status: 304, headers });
  }
  return new Response(PAGINA_HTML, { headers });
}

// --- frente A 2026-12-19: ETag/304 na spec (fila 218) ---
// Corpo exato da spec viva de 2026-12-19 (28.363 B, SHA-256 83806b0b811b768d...),
// congelado como constante ao lado do ETag. Cache-Control segue no-store (decisao do desenho).
const __IMEI_OPENAPI_BODY = "{\n  \"openapi\": \"3.1.0\",\n  \"info\": {\n    \"title\": \"IMEI Pro API\",\n    \"version\": \"1.7.0\",\n    \"x-atualizado-em\": \"2026-12-18\",\n    \"description\": \"Valida\u00e7\u00e3o estrutural de IMEI (d\u00edgitos, Luhn, TAC), EID do eSIM (32 d\u00edgitos, MOD 97-10), ICCID do chip (19 ou 20 d\u00edgitos come\u00e7ando com 89, Luhn) e IMEISV (16 d\u00edgitos, sem d\u00edgito verificador), sem armazenar o n\u00famero, marca/modelo/variantes pela base pr\u00f3pria de TAC (277.523 registros, a partir da base p\u00fablica tac-database, licen\u00e7a MIT; Osmocom TAC Database, CC-BY-SA v3.0, s\u00f3 como reserva para TAC fora da base pr\u00f3pria) e gera\u00e7\u00e3o de IMEI de teste rotulado. Sem chave obrigat\u00f3ria; rota p\u00fablica s\u00f3 leitura. Toda resposta JSON traz mensagem simples com o pr\u00f3ximo passo, evidencia (observado, derivado, inferencia, desconhecido e limitacoes) e detalhe t\u00e9cnico; erro traz tamb\u00e9m proximoPasso.\"\n  },\n  \"servers\": [\n    {\n      \"url\": \"https://imei-pro-api.lukbras847.workers.dev\"\n    }\n  ],\n  \"paths\": {\n    \"/health\": {\n      \"get\": {\n        \"operationId\": \"health\",\n        \"summary\": \"Estado da API\",\n        \"responses\": {\n          \"200\": {\n            \"description\": \"OK\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Health\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/fontes\": {\n      \"get\": {\n        \"operationId\": \"fontes\",\n        \"summary\": \"P\u00e1gina de fontes desta API: de onde vem o que ela responde (base pr\u00f3pria de TAC no Supabase pr\u00f3prio, montada da base p\u00fablica tac-database, licen\u00e7a MIT, com reserva na Osmocom TAC Database, CC-BY-SA v3.0, consultada na origem)\",\n        \"responses\": {\n          \"200\": {\n            \"description\": \"HTML\",\n            \"content\": {\n              \"text/html\": {\n                \"schema\": {\n                  \"type\": \"string\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/validar\": {\n      \"get\": {\n        \"operationId\": \"validar\",\n        \"summary\": \"Validar IMEI\",\n        \"parameters\": [\n          {\n            \"name\": \"imei\",\n            \"in\": \"query\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      },\n      \"post\": {\n        \"operationId\": \"validarPost\",\n        \"summary\": \"Validar IMEI (JSON, n\u00e3o grava nada)\",\n        \"requestBody\": {\n          \"content\": {\n            \"application/json\": {\n              \"schema\": {\n                \"type\": \"object\",\n                \"properties\": {\n                  \"imei\": {\n                    \"type\": \"string\"\n                  }\n                }\n              }\n            }\n          }\n        },\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/imei/{imei}\": {\n      \"get\": {\n        \"operationId\": \"validarImei\",\n        \"summary\": \"Validar IMEI pela rota\",\n        \"parameters\": [\n          {\n            \"name\": \"imei\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/eid/{eid}\": {\n      \"get\": {\n        \"operationId\": \"validarEid\",\n        \"summary\": \"Validar EID do eSIM (32 d\u00edgitos, d\u00edgitos de confer\u00eancia MOD 97-10; s\u00f3 estrutura, n\u00e3o armazena)\",\n        \"parameters\": [\n          {\n            \"name\": \"eid\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/iccid/{iccid}\": {\n      \"get\": {\n        \"operationId\": \"validarIccid\",\n        \"summary\": \"Validar ICCID do chip (19 ou 20 d\u00edgitos, come\u00e7a com 89, Luhn; s\u00f3 estrutura, n\u00e3o armazena)\",\n        \"parameters\": [\n          {\n            \"name\": \"iccid\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/imeisv/{imeisv}\": {\n      \"get\": {\n        \"operationId\": \"validarImeisv\",\n        \"summary\": \"Validar IMEISV (16 d\u00edgitos, sem d\u00edgito verificador, termina na vers\u00e3o do software)\",\n        \"parameters\": [\n          {\n            \"name\": \"imeisv\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Validacao\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/serial/{serial}\": {\n      \"get\": {\n        \"operationId\": \"validarSerial\",\n        \"summary\": \"Validar n\u00famero de s\u00e9rie do aparelho (s\u00f3 formato; n\u00e3o traz modelo)\",\n        \"parameters\": [\n          {\n            \"name\": \"serial\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Resultado da valida\u00e7\u00e3o de formato do serial\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Serial\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/tac/{tac}\": {\n      \"get\": {\n        \"operationId\": \"consultarTac\",\n        \"summary\": \"Consultar TAC (8 d\u00edgitos): marca, modelo e variantes na base p\u00fablica\",\n        \"parameters\": [\n          {\n            \"name\": \"tac\",\n            \"in\": \"path\",\n            \"required\": true,\n            \"schema\": {\n              \"type\": \"string\"\n            }\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"Dados do TAC ou null honesto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Tac\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    },\n    \"/api/gerar\": {\n      \"get\": {\n        \"operationId\": \"gerar\",\n        \"summary\": \"Gerar IMEI de teste rotulado\",\n        \"parameters\": [\n          {\n            \"name\": \"quantidade\",\n            \"in\": \"query\",\n            \"schema\": {\n              \"type\": \"integer\",\n              \"minimum\": 1,\n              \"maximum\": 20,\n              \"default\": 1\n            }\n          },\n          {\n            \"name\": \"tac\",\n            \"in\": \"query\",\n            \"schema\": {\n              \"type\": \"string\"\n            },\n            \"description\": \"TAC de 8 d\u00edgitos opcional\"\n          }\n        ],\n        \"responses\": {\n          \"200\": {\n            \"description\": \"IMEIs de teste\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Gerar\"\n                }\n              }\n            }\n          },\n          \"405\": {\n            \"description\": \"M\u00e9todo n\u00e3o permitido: API p\u00fablica s\u00f3 leitura, escrita e exclus\u00e3o bloqueadas\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          },\n          \"429\": {\n            \"description\": \"Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto\",\n            \"content\": {\n              \"application/json\": {\n                \"schema\": {\n                  \"$ref\": \"#/components/schemas/Erro\"\n                }\n              }\n            }\n          }\n        }\n      }\n    }\n  },\n  \"components\": {\n    \"schemas\": {\n      \"Evidencia\": {\n        \"type\": \"object\",\n        \"properties\": {\n          \"observado\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"derivado\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"inferencia\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"desconhecido\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"limitacoes\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Detalhe\": {\n        \"type\": \"object\",\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"rota\": {\n            \"type\": \"string\"\n          },\n          \"parametrosAceitos\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"somenteLeitura\": {\n            \"type\": \"boolean\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"CanalOficial\": {\n        \"type\": \"object\",\n        \"properties\": {\n          \"nome\": {\n            \"type\": \"string\"\n          },\n          \"url\": {\n            \"type\": \"string\"\n          },\n          \"uso\": {\n            \"type\": \"string\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"ConsultaOficial\": {\n        \"type\": \"object\",\n        \"properties\": {\n          \"bloqueio\": {\n            \"type\": \"string\"\n          },\n          \"observacao\": {\n            \"type\": \"string\"\n          },\n          \"instrucao\": {\n            \"type\": \"string\"\n          },\n          \"canais\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"$ref\": \"#/components/schemas/CanalOficial\"\n            }\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"ReportingBody\": {\n        \"type\": \"object\",\n        \"properties\": {\n          \"codigo\": {\n            \"type\": \"string\"\n          },\n          \"nome\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Health\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"api\",\n          \"versao\",\n          \"status\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"api\": {\n            \"type\": \"string\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"somenteLeitura\": {\n            \"type\": \"boolean\"\n          },\n          \"limitePorMinutoPorIp\": {\n            \"type\": \"integer\"\n          },\n          \"baseTac\": {\n            \"type\": \"object\",\n            \"properties\": {\n              \"fonte\": {\n                \"type\": \"string\"\n              },\n              \"registros\": {\n                \"type\": \"integer\"\n              },\n              \"atualizadaEm\": {\n                \"type\": \"string\"\n              },\n              \"origem\": {\n                \"type\": \"string\"\n              },\n              \"reserva\": {\n                \"type\": \"string\"\n              }\n            },\n            \"additionalProperties\": true\n          },\n          \"endpoints\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          },\n          \"service\": {\n            \"type\": \"string\"\n          },\n          \"version\": {\n            \"type\": \"string\"\n          },\n          \"status\": {\n            \"type\": \"string\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Validacao\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"entrada\",\n          \"valido\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"entrada\": {\n            \"type\": \"string\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"valido\": {\n            \"type\": \"boolean\"\n          },\n          \"tipo\": {\n            \"type\": \"string\"\n          },\n          \"motivo\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"imei\": {\n            \"type\": \"string\"\n          },\n          \"eid\": {\n            \"type\": \"string\"\n          },\n          \"iccid\": {\n            \"type\": \"string\"\n          },\n          \"imeisv\": {\n            \"type\": \"string\"\n          },\n          \"formatado\": {\n            \"type\": \"string\"\n          },\n          \"serial\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"digitoVerificador\": {\n            \"type\": \"string\"\n          },\n          \"digitoVerificadorEsperado\": {\n            \"type\": \"string\"\n          },\n          \"luhn\": {\n            \"type\": \"string\"\n          },\n          \"mod97\": {\n            \"type\": \"string\"\n          },\n          \"restoMod97\": {\n            \"type\": \"integer\"\n          },\n          \"digitosConferencia\": {\n            \"type\": \"string\"\n          },\n          \"comprimento\": {\n            \"type\": \"integer\"\n          },\n          \"prefixo\": {\n            \"type\": \"string\"\n          },\n          \"codigoPais\": {\n            \"type\": \"string\"\n          },\n          \"svn\": {\n            \"type\": \"string\"\n          },\n          \"versaoSoftware\": {\n            \"type\": \"string\"\n          },\n          \"tac\": {\n            \"type\": \"string\"\n          },\n          \"reportingBody\": {\n            \"$ref\": \"#/components/schemas/ReportingBody\"\n          },\n          \"marca\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"fabricante\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"modelo\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"variante\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"variantes\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"fonteFabricante\": {\n            \"type\": \"string\"\n          },\n          \"observacao\": {\n            \"type\": \"string\"\n          },\n          \"avisos\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"consultaOficial\": {\n            \"$ref\": \"#/components/schemas/ConsultaOficial\"\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Serial\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"valido\",\n          \"serial\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"entrada\": {\n            \"type\": \"string\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"tipo\": {\n            \"type\": \"string\"\n          },\n          \"serial\": {\n            \"type\": \"string\"\n          },\n          \"valido\": {\n            \"type\": \"boolean\"\n          },\n          \"validoFormato\": {\n            \"type\": \"boolean\"\n          },\n          \"comprimento\": {\n            \"type\": \"integer\"\n          },\n          \"contemLetras\": {\n            \"type\": \"boolean\"\n          },\n          \"formatoProvavel\": {\n            \"type\": \"string\"\n          },\n          \"marca\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"fabricante\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"modelo\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"avisos\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Tac\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"tac\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"tac\": {\n            \"type\": \"string\"\n          },\n          \"reportingBody\": {\n            \"$ref\": \"#/components/schemas/ReportingBody\"\n          },\n          \"marca\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"fabricante\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"modelo\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"variante\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"variantes\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"type\": \"string\"\n            }\n          },\n          \"fonteFabricante\": {\n            \"type\": \"string\"\n          },\n          \"observacao\": {\n            \"type\": \"string\"\n          },\n          \"armazenamento\": {\n            \"type\": [\n              \"string\",\n              \"null\"\n            ]\n          },\n          \"consultaOficial\": {\n            \"$ref\": \"#/components/schemas/ConsultaOficial\"\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"GerarItem\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"imei\",\n          \"teste\"\n        ],\n        \"properties\": {\n          \"imei\": {\n            \"type\": \"string\"\n          },\n          \"formatado\": {\n            \"type\": \"string\"\n          },\n          \"tac\": {\n            \"type\": \"string\"\n          },\n          \"serial\": {\n            \"type\": \"string\"\n          },\n          \"teste\": {\n            \"type\": \"boolean\"\n          },\n          \"aviso\": {\n            \"type\": \"string\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Gerar\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"quantidade\",\n          \"itens\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          },\n          \"teste\": {\n            \"type\": \"boolean\"\n          },\n          \"quantidade\": {\n            \"type\": \"integer\"\n          },\n          \"itens\": {\n            \"type\": \"array\",\n            \"items\": {\n              \"$ref\": \"#/components/schemas/GerarItem\"\n            }\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          }\n        },\n        \"additionalProperties\": true\n      },\n      \"Erro\": {\n        \"type\": \"object\",\n        \"required\": [\n          \"ok\",\n          \"erro\",\n          \"mensagem\",\n          \"proximoPasso\"\n        ],\n        \"properties\": {\n          \"versao\": {\n            \"type\": \"string\"\n          },\n          \"atualizadoEm\": {\n            \"type\": \"string\"\n          },\n          \"ok\": {\n            \"type\": \"boolean\"\n          },\n          \"erro\": {\n            \"type\": \"string\"\n          },\n          \"mensagem\": {\n            \"type\": \"string\"\n          },\n          \"proximoPasso\": {\n            \"type\": \"string\"\n          },\n          \"evidencia\": {\n            \"$ref\": \"#/components/schemas/Evidencia\"\n          },\n          \"detalhe\": {\n            \"$ref\": \"#/components/schemas/Detalhe\"\n          },\n          \"semChave\": {\n            \"type\": \"boolean\"\n          }\n        },\n        \"additionalProperties\": true\n      }\n    }\n  }\n}";
const __IMEI_OPENAPI_ETAG = 'W/"imei-openapi-00a7a356c66d7237"';

function openapi(origem) {
  return {
    openapi: "3.1.0",
    info: {
      title: "IMEI Pro API",
      version: VERSAO,
      "x-atualizado-em": ATUALIZADO_EM,
      description:
        "Validação estrutural de IMEI (dígitos, Luhn, TAC), EID do eSIM (32 dígitos, MOD 97-10), ICCID do chip (19 ou 20 dígitos começando com 89, Luhn) e IMEISV (16 dígitos, sem dígito verificador), sem armazenar o número, marca/modelo/variantes pela base própria de TAC (277.523 registros, a partir da base pública tac-database, licença MIT; Osmocom TAC Database, CC-BY-SA v3.0, só como reserva para TAC fora da base própria) e geração de IMEI de teste rotulado. Sem chave obrigatória; rota pública só leitura. Toda resposta JSON traz mensagem simples com o próximo passo, evidencia (observado, derivado, inferencia, desconhecido e limitacoes) e detalhe técnico; erro traz também proximoPasso.",
    },
    servers: [{ url: origem }],
    paths: {
      "/health": { get: { operationId: "health", summary: "Estado da API", responses: { 200: { description: "OK", content: { "application/json": { schema: { $ref: "#/components/schemas/Health" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } } } },
      "/api/validar": {
        get: {
          operationId: "validar",
          summary: "Validar IMEI",
          parameters: [{ name: "imei", in: "query", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
        post: {
          operationId: "validarPost",
          summary: "Validar IMEI (JSON, não grava nada)",
          requestBody: { content: { "application/json": { schema: { type: "object", properties: { imei: { type: "string" } } } } } },
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/imei/{imei}": {
        get: {
          operationId: "validarImei",
          summary: "Validar IMEI pela rota",
          parameters: [{ name: "imei", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/eid/{eid}": {
        get: {
          operationId: "validarEid",
          summary: "Validar EID do eSIM (32 dígitos, dígitos de conferência MOD 97-10; só estrutura, não armazena)",
          parameters: [{ name: "eid", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/iccid/{iccid}": {
        get: {
          operationId: "validarIccid",
          summary: "Validar ICCID do chip (19 ou 20 dígitos, começa com 89, Luhn; só estrutura, não armazena)",
          parameters: [{ name: "iccid", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/imeisv/{imeisv}": {
        get: {
          operationId: "validarImeisv",
          summary: "Validar IMEISV (16 dígitos, sem dígito verificador, termina na versão do software)",
          parameters: [{ name: "imeisv", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação", content: { "application/json": { schema: { $ref: "#/components/schemas/Validacao" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/serial/{serial}": {
        get: {
          operationId: "validarSerial",
          summary: "Validar número de série do aparelho (só formato; não traz modelo)",
          parameters: [{ name: "serial", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Resultado da validação de formato do serial", content: { "application/json": { schema: { $ref: "#/components/schemas/Serial" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/tac/{tac}": {
        get: {
          operationId: "consultarTac",
          summary: "Consultar TAC (8 dígitos): marca, modelo e variantes na base pública",
          parameters: [{ name: "tac", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "Dados do TAC ou null honesto", content: { "application/json": { schema: { $ref: "#/components/schemas/Tac" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
      "/api/gerar": {
        get: {
          operationId: "gerar",
          summary: "Gerar IMEI de teste rotulado",
          parameters: [
            { name: "quantidade", in: "query", schema: { type: "integer", minimum: 1, maximum: 20, default: 1 } },
            { name: "tac", in: "query", schema: { type: "string" }, description: "TAC de 8 dígitos opcional" },
          ],
          responses: { 200: { description: "IMEIs de teste", content: { "application/json": { schema: { $ref: "#/components/schemas/Gerar" } } } }, 405: { description: "Método não permitido: API pública só leitura, escrita e exclusão bloqueadas", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } }, 429: { description: "Limite de 60 pedidos por minuto por IP excedido; aguarde cerca de 1 minuto", content: { "application/json": { schema: { $ref: "#/components/schemas/Erro" } } } } },
        },
      },
    },
    components: {
      schemas: {
        Evidencia: {
          type: "object",
          properties: {
            observado: { type: "array", items: { type: "string" } },
            derivado: { type: "array", items: { type: "string" } },
            inferencia: { type: "array", items: { type: "string" } },
            desconhecido: { type: "array", items: { type: "string" } },
            limitacoes: { type: "array", items: { type: "string" } },
          },
          additionalProperties: true,
        },
        Detalhe: {
          type: "object",
          properties: {
            versao: { type: "string" },
            rota: { type: "string" },
            parametrosAceitos: { type: "array", items: { type: "string" } },
            semChave: { type: "boolean" },
            somenteLeitura: { type: "boolean" },
          },
          additionalProperties: true,
        },
        CanalOficial: {
          type: "object",
          properties: { nome: { type: "string" }, url: { type: "string" }, uso: { type: "string" } },
          additionalProperties: true,
        },
        ConsultaOficial: {
          type: "object",
          properties: {
            bloqueio: { type: "string" },
            observacao: { type: "string" },
            instrucao: { type: "string" },
            canais: { type: "array", items: { $ref: "#/components/schemas/CanalOficial" } },
          },
          additionalProperties: true,
        },
        ReportingBody: {
          type: "object",
          properties: { codigo: { type: "string" }, nome: { type: ["string", "null"] } },
          additionalProperties: true,
        },
        Health: {
          type: "object",
          required: ["ok", "api", "versao", "status"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            api: { type: "string" },
            semChave: { type: "boolean" },
            somenteLeitura: { type: "boolean" },
            limitePorMinutoPorIp: { type: "integer" },
            baseTac: {
              type: "object",
              properties: {
                fonte: { type: "string" },
                registros: { type: "integer" },
                atualizadaEm: { type: "string" },
                origem: { type: "string" },
                reserva: { type: "string" },
              },
              additionalProperties: true,
            },
            endpoints: { type: "array", items: { type: "string" } },
            mensagem: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
            service: { type: "string" },
            version: { type: "string" },
            status: { type: "string" },
          },
          additionalProperties: true,
        },
        Validacao: {
          type: "object",
          required: ["ok", "entrada", "valido"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            entrada: { type: "string" },
            semChave: { type: "boolean" },
            valido: { type: "boolean" },
            tipo: { type: "string" },
            motivo: { type: ["string", "null"] },
            imei: { type: "string" },
            eid: { type: "string" },
            iccid: { type: "string" },
            imeisv: { type: "string" },
            formatado: { type: "string" },
            serial: { type: ["string", "null"] },
            digitoVerificador: { type: "string" },
            digitoVerificadorEsperado: { type: "string" },
            luhn: { type: "string" },
            mod97: { type: "string" },
            restoMod97: { type: "integer" },
            digitosConferencia: { type: "string" },
            comprimento: { type: "integer" },
            prefixo: { type: "string" },
            codigoPais: { type: "string" },
            svn: { type: "string" },
            versaoSoftware: { type: "string" },
            tac: { type: "string" },
            reportingBody: { $ref: "#/components/schemas/ReportingBody" },
            marca: { type: ["string", "null"] },
            fabricante: { type: ["string", "null"] },
            modelo: { type: ["string", "null"] },
            variante: { type: ["string", "null"] },
            variantes: { type: "array", items: { type: "string" } },
            fonteFabricante: { type: "string" },
            observacao: { type: "string" },
            avisos: { type: "array", items: { type: "string" } },
            consultaOficial: { $ref: "#/components/schemas/ConsultaOficial" },
            mensagem: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
          },
          additionalProperties: true,
        },
        Serial: {
          type: "object",
          required: ["ok", "valido", "serial"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            entrada: { type: "string" },
            semChave: { type: "boolean" },
            tipo: { type: "string" },
            serial: { type: "string" },
            valido: { type: "boolean" },
            validoFormato: { type: "boolean" },
            comprimento: { type: "integer" },
            contemLetras: { type: "boolean" },
            formatoProvavel: { type: "string" },
            marca: { type: ["string", "null"] },
            fabricante: { type: ["string", "null"] },
            modelo: { type: ["string", "null"] },
            avisos: { type: "array", items: { type: "string" } },
            mensagem: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
          },
          additionalProperties: true,
        },
        Tac: {
          type: "object",
          required: ["ok", "tac"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            semChave: { type: "boolean" },
            tac: { type: "string" },
            reportingBody: { $ref: "#/components/schemas/ReportingBody" },
            marca: { type: ["string", "null"] },
            fabricante: { type: ["string", "null"] },
            modelo: { type: ["string", "null"] },
            variante: { type: ["string", "null"] },
            variantes: { type: "array", items: { type: "string" } },
            fonteFabricante: { type: "string" },
            observacao: { type: "string" },
            armazenamento: { type: ["string", "null"] },
            consultaOficial: { $ref: "#/components/schemas/ConsultaOficial" },
            mensagem: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
          },
          additionalProperties: true,
        },
        GerarItem: {
          type: "object",
          required: ["imei", "teste"],
          properties: {
            imei: { type: "string" },
            formatado: { type: "string" },
            tac: { type: "string" },
            serial: { type: "string" },
            teste: { type: "boolean" },
            aviso: { type: "string" },
          },
          additionalProperties: true,
        },
        Gerar: {
          type: "object",
          required: ["ok", "quantidade", "itens"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            semChave: { type: "boolean" },
            teste: { type: "boolean" },
            quantidade: { type: "integer" },
            itens: { type: "array", items: { $ref: "#/components/schemas/GerarItem" } },
            mensagem: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
          },
          additionalProperties: true,
        },
        Erro: {
          type: "object",
          required: ["ok", "erro", "mensagem", "proximoPasso"],
          properties: {
            versao: { type: "string" },
            atualizadoEm: { type: "string" },
            ok: { type: "boolean" },
            erro: { type: "string" },
            mensagem: { type: "string" },
            proximoPasso: { type: "string" },
            evidencia: { $ref: "#/components/schemas/Evidencia" },
            detalhe: { $ref: "#/components/schemas/Detalhe" },
            semChave: { type: "boolean" },
          },
          additionalProperties: true,
        },
      },
    },
  };
}


// __ozHealthHeaders20261217: padrao health/headers sem mudar rotas nem dados.
const __ozOrigDefault = {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";
    const metodo = request.method.toUpperCase();

    if (metodo === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: {
          "access-control-allow-origin": "*",
          "access-control-allow-methods": "GET, POST, OPTIONS",
          "access-control-allow-headers": "content-type, authorization",
          "access-control-max-age": "86400",
          ...HEADERS_SEGURANCA,
        },
      });
    }

    // Só leitura: escrita/exclusão bloqueadas. POST só valida (não grava).
    const postPermitido = metodo === "POST" && path === "/api/validar";
    if (!["GET", "HEAD"].includes(metodo) && !postPermitido) {
      return erro(
        405,
        "metodo_nao_permitido",
        "API pública só leitura. Escrita e exclusão são bloqueadas, e nada foi alterado.",
        { allow: "GET, HEAD, OPTIONS" },
        {
          rota: path,
          proximoPasso:
            "Use GET para validar (ex.: /api/validar?imei=490154203237518). POST só é aceito em /api/validar e também não grava nada.",
          evidencia: {
            observado: [`método recebido: ${metodo}`, `rota pedida: ${path}`],
            derivado: ["nada foi gravado nem alterado"],
            desconhecido: ["o resultado da validação não foi calculado"],
            limitacoes: LIMITACOES_IMEI,
          },
        }
      );
    }

    const limite = antiabuso(request);
    const headersCota = {
      "x-ratelimit-limit": String(LIMITE_POR_MINUTO),
      "x-ratelimit-remaining": String(limite.restante),
      "x-ratelimit-window": "60",
      "x-ratelimit-scope": "per-isolate-ip",
    };
    if (limite.bloqueado) {
      return erro(
        429,
        "limite_excedido",
        `Muitos pedidos em pouco tempo: o limite é ${LIMITE_POR_MINUTO} por minuto por IP. Nada foi alterado.`,
        { "retry-after": "60", ...headersCota },
        {
          rota: path,
          proximoPasso: "Aguarde cerca de 1 minuto e tente de novo, sem repetir o pedido em sequência.",
          evidencia: {
            observado: [`rota pedida: ${path}`, `limite por minuto por IP: ${LIMITE_POR_MINUTO}`],
            derivado: ["a cota deste IP neste minuto acabou", "nada foi gravado nem alterado"],
            desconhecido: ["o resultado da validação não foi calculado"],
            limitacoes: LIMITACOES_IMEI,
          },
        }
      );
    }

    if (path === "/") {
      const accept = request.headers.get("accept") || "";
      if (accept.includes("application/json") && !accept.includes("text/html")) {
        return json(
          {
            ok: true,
            api: "imei-pro-api",
            semChave: true,
            somenteLeitura: true,
            limitePorMinutoPorIp: LIMITE_POR_MINUTO,
            endpoints: ["/health", "/api/validar?imei=", "/api/imei/{imei}", "/api/eid/{eid}", "/api/iccid/{iccid}", "/api/imeisv/{imeisv}", "/api/serial/{serial}", "/api/tac/{tac}", "/api/gerar?quantidade=", "/openapi.json"],
            mensagem: "API de validação de IMEI no ar, sem chave obrigatória. Próximo passo: valide um IMEI em /api/validar?imei=490154203237518.",
            evidencia: evidencia({
              observado: [`versão no ar: ${VERSAO}`, "a rota / respondeu em JSON para cliente de API"],
              derivado: ["sem chave obrigatória e somente leitura, pela configuração desta API"],
              desconhecido: ["bloqueio ou roubo de aparelho, que esta API não consulta"],
              limitacoes: LIMITACOES_IMEI,
            }),
            detalhe: detalheTecnico("/", []),
          },
          200,
          headersCota
        );
      }
      return paginaRaiz(request);
    }

    if (path === "/health" || path === "/api/health") {
      return json(
        {
          ok: true,
          api: "imei-pro-api",
          semChave: true,
          somenteLeitura: true,
          limitePorMinutoPorIp: LIMITE_POR_MINUTO,
          baseTac: { fonte: "base própria (Supabase)", registros: 277523, atualizadaEm: "2026-12-16", origem: "base pública tac-database, licença MIT", reserva: FONTE_TAC.nome },
          endpoints: ["/api/validar?imei=", "/api/validar?imei=&serial=", "/api/imei/{imei}", "/api/eid/{eid}", "/api/iccid/{iccid}", "/api/imeisv/{imeisv}", "/api/serial/{serial}", "/api/tac/{tac}", "/api/gerar?quantidade="],
          mensagem:
            "A API está no ar e não pede chave. Próximo passo: valide um IMEI em /api/validar?imei=490154203237518.",
          evidencia: evidencia({
            observado: [`versão no ar: ${VERSAO}`, "a rota /health respondeu"],
            derivado: ["sem chave obrigatória e somente leitura, pela configuração desta API"],
            desconhecido: ["o estado da base própria de TAC não é testado nesta chamada"],
            limitacoes: LIMITACOES_IMEI,
          }),
          detalhe: detalheTecnico("/health", []),
        },
        200,
        headersCota
      );
    }

    if (path === "/openapi.json") {
      const __inm = request.headers.get("If-None-Match");
      const __forte = __IMEI_OPENAPI_ETAG.replace(/^W\//, "");
      const __casa = !!__inm && __inm.split(",").map((s) => s.trim()).some((v) => v === "*" || v.replace(/^W\//, "") === __forte);
      const __specHeaders = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-origin": "*", "access-control-expose-headers": "ETag", etag: __IMEI_OPENAPI_ETAG, ...HEADERS_SEGURANCA, ...headersCota };
      if (__casa) return new Response(null, { status: 304, headers: __specHeaders });
      return new Response(__IMEI_OPENAPI_BODY, { headers: __specHeaders });
    }

    if (path === "/api/validar") {
      let imei = url.searchParams.get("imei");
      let serial = url.searchParams.get("serial");
      let eid = url.searchParams.get("eid");
      let iccid = url.searchParams.get("iccid");
      let imeisv = url.searchParams.get("imeisv");
      if (postPermitido) {
        try {
          const corpo = await request.json();
          imei = corpo?.imei ?? imei;
          serial = corpo?.serial ?? serial;
          eid = corpo?.eid ?? eid;
          iccid = corpo?.iccid ?? iccid;
          imeisv = corpo?.imeisv ?? imeisv;
        } catch {
          return erro(
            400,
            "json_invalido",
            "O corpo do pedido não é um JSON válido, então nada foi validado.",
            headersCota,
            {
              rota: "/api/validar",
              parametrosAceitos: ["imei", "serial", "eid", "iccid", "imeisv"],
              proximoPasso:
                'Envie JSON como {"imei":"490154203237518"} ou use GET /api/validar?imei=490154203237518.',
            }
          );
        }
      }
      if (!imei && !serial && !eid && !iccid && !imeisv)
        return erro(
          400,
          "imei_ausente",
          "Faltou informar o IMEI ou o número de série, então nada foi validado.",
          headersCota,
          {
            rota: "/api/validar",
            parametrosAceitos: ["imei", "serial", "eid", "iccid", "imeisv"],
            proximoPasso:
              "Informe o IMEI (/api/validar?imei=490154203237518) ou o serial (/api/validar?serial=A1B2C3D4E5F6) e tente de novo.",
          }
        );
      if (imei && serial) {
        const rImei = leituraImei(await enriquecerComTac(validarImei(imei), env), "/api/validar");
        const rSerial = leituraSerial(validarSerial(serial), "/api/validar");
        const valido = Boolean(rImei.valido && rSerial.valido);
        return json(
          {
            ok: true,
            valido,
            mensagem: valido
              ? "IMEI e número de série conferem no formato. Próximo passo: confira marca e modelo no aparelho antes de gravar; bloqueio e roubo não são consultados aqui."
              : "IMEI e/ou número de série não conferiram. Próximo passo: veja a mensagem de cada um nesta resposta, confira na etiqueta e tente de novo.",
            evidencia: evidencia({
              observado: [`IMEI recebido: ${imei}`, `serial recebido: ${serial}`],
              derivado: [
                `IMEI: ${rImei.valido ? "confere" : "não confere"}`,
                `serial: ${rSerial.valido ? "confere" : "não confere"}`,
              ],
              desconhecido: ["bloqueio ou roubo do aparelho", "marca e modelo a partir do serial"],
              limitacoes: LIMITACOES_IMEI,
            }),
            detalhe: detalheTecnico("/api/validar", ["imei", "serial"]),
            imei: rImei,
            serial: rSerial,
          },
          200,
          headersCota
        );
      }
      if (eid) return json({ ok: true, ...leituraImei(validarEid(eid), "/api/validar") }, 200, headersCota);
      if (iccid) return json({ ok: true, ...leituraImei(validarIccid(iccid), "/api/validar") }, 200, headersCota);
      if (imeisv)
        return json(
          { ok: true, ...leituraImei(await enriquecerComTac(validarImeisv(imeisv), env), "/api/validar") },
          200, headersCota
        );
      if (serial) return json({ ok: true, ...leituraSerial(validarSerial(serial), "/api/validar") }, 200, headersCota);
      return json(
        { ok: true, ...leituraImei(await enriquecerComTac(validarImei(imei), env), "/api/validar") },
        200,
        headersCota
      );
    }

    const mSerial = path.match(/^\/api\/serial\/(.+)$/);
    if (mSerial)
      return json(
        { ok: true, ...leituraSerial(validarSerial(decodeURIComponent(mSerial[1])), "/api/serial/{serial}") },
        200,
        headersCota
      );

    const mImei = path.match(/^\/api\/imei\/(.+)$/);
    if (mImei)
      return json(
        {
          ok: true,
          ...leituraImei(await enriquecerComTac(validarImei(decodeURIComponent(mImei[1])), env), "/api/imei/{imei}"),
        },
        200,
        headersCota
      );

    const mEid = path.match(/^\/api\/eid\/(.+)$/);
    if (mEid)
      return json({ ok: true, ...leituraImei(validarEid(decodeURIComponent(mEid[1])), "/api/eid/{eid}") }, 200, headersCota);

    const mIccid = path.match(/^\/api\/iccid\/(.+)$/);
    if (mIccid)
      return json({ ok: true, ...leituraImei(validarIccid(decodeURIComponent(mIccid[1])), "/api/iccid/{iccid}") }, 200, headersCota);

    const mImeisv = path.match(/^\/api\/imeisv\/(.+)$/);
    if (mImeisv)
      return json(
        { ok: true, ...leituraImei(await enriquecerComTac(validarImeisv(decodeURIComponent(mImeisv[1])), env), "/api/imeisv/{imeisv}") },
        200, headersCota
      );

    const mTac = path.match(/^\/api\/tac\/(\d{8})$/);
    if (mTac)
      return json(
        { ok: true, semChave: true, ...leituraTac(await enriquecerComTac(infoTac(mTac[1]), env), "/api/tac/{tac}") },
        200,
        headersCota
      );
    if (path.startsWith("/api/tac/"))
      return erro(400, "tac_invalido", "O TAC precisa ter 8 dígitos, então nada foi consultado.", headersCota, {
        rota: "/api/tac/{tac}",
        parametrosAceitos: ["tac"],
        proximoPasso: "Envie o TAC com 8 dígitos, por exemplo /api/tac/49015420.",
      });

    if (path === "/api/gerar") {
      const qtdBruta = Number(url.searchParams.get("quantidade") || "1");
      const quantidade = Number.isFinite(qtdBruta) ? Math.min(20, Math.max(1, Math.floor(qtdBruta))) : 1;
      const tac = url.searchParams.get("tac");
      const itens = [];
      for (let i = 0; i < quantidade; i++) {
        const item = gerarImeiTeste(tac);
        if (!item)
          return erro(400, "tac_invalido", "O TAC informado não tem 8 dígitos, então nada foi gerado.", headersCota, {
            rota: "/api/gerar",
            parametrosAceitos: ["quantidade", "tac"],
            proximoPasso: "Corrija o TAC para 8 dígitos ou tire o parâmetro tac para gerar com TAC de teste.",
          });
        itens.push(item);
      }
      return json(
        {
          ok: true,
          semChave: true,
          teste: true,
          quantidade,
          itens,
          mensagem:
            quantidade === 1
              ? "Um IMEI de teste foi gerado. Próximo passo: use só para testar formulário ou sistema; não grave em aparelho nem use como se fosse real."
              : `${quantidade} IMEIs de teste foram gerados. Próximo passo: use só para testar formulário ou sistema; não grave em aparelho nem use como se fosse real.`,
          evidencia: evidencia({
            observado: [
              tac ? `TAC pedido: ${tac}` : "nenhum TAC pedido; foi usado reporting body 00, reservado para testes",
              `quantidade gerada: ${quantidade}`,
            ],
            derivado: [
              "dígito verificador calculado para cada IMEI gerado",
              "cada item sai rotulado com teste: true",
            ],
            desconhecido: ["nenhum aparelho real corresponde a esses números"],
            limitacoes: ["Número gerado aqui não é IMEI atribuído a aparelho real."],
          }),
          detalhe: detalheTecnico("/api/gerar", ["quantidade", "tac"]),
        },
        200,
        headersCota
      );
    }

    return erro(404, "rota_nao_encontrada", "Esse endereço não existe nesta API. Nada foi alterado.", headersCota, {
      rota: path,
      proximoPasso: "Veja os endereços válidos na página inicial (/) e tente de novo.",
      evidencia: {
        observado: [`rota pedida: ${path}`],
        derivado: ["nada foi gravado nem alterado"],
        desconhecido: ["o resultado da validação não foi calculado"],
        limitacoes: LIMITACOES_IMEI,
      },
    });
  },
};
async function __ozHealthHeadersFetch(req, env, ctx) {
    { // Antiabuso (2026-12-20, __ozAntiabusoBinding_20261220): binding RATE_LIMITER da plataforma, 300/min por IP.
      try {
        if (env && env.RATE_LIMITER && typeof env.RATE_LIMITER.limit === "function") {
          const __rl = await env.RATE_LIMITER.limit({ key: req.headers.get("cf-connecting-ip") || "anon" });
          if (!__rl.success) return new Response(JSON.stringify({ ok: false, code: "RATE_LIMITED", erro: "Limite de requisições atingido. Tente de novo em instantes.", error: "Limite de requisições atingido. Tente de novo em instantes." }), { status: 429, headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60", "X-RateLimit-Limit": "300", "X-RateLimit-Remaining": "0", "X-RateLimit-Scope": "binding" } });
        }
      } catch (e) { /* binding indisponivel: segue o fluxo normal da API */ }
    }

  const res = await __ozOrigDefault.fetch(req, env, ctx);
  const url = new URL(req.url);
  const headers = new Headers(res.headers);
  headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  headers.set('X-Frame-Options', 'DENY');
  headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'no-referrer');
  if (!headers.has('X-RateLimit-Window')) headers.set('X-RateLimit-Window', '60');
  if (!headers.has('X-RateLimit-Scope')) headers.set('X-RateLimit-Scope', 'per-isolate-ip');
  const ct = headers.get('Content-Type') || '';
  if (ct.includes('application/json') && !headers.has('Content-Security-Policy')) {
    headers.set('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'; sandbox");
  }
  if (url.pathname === '/health' && (req.method === 'GET' || req.method === 'HEAD')) {
    headers.set('Cache-Control', 'no-store');
    headers.delete('ETag'); headers.delete('Content-Length');
    if (ct.includes('application/json')) {
      try {
        const data = await res.clone().json();
        if (data && typeof data === 'object' && !Array.isArray(data)) {
          if (data.ok === undefined) data.ok = res.status >= 200 && res.status < 300;
          if (!data.service) data.service = "imei-pro-api";
          if (!data.version) data.version = data.versao || VERSAO;
          if (!data.status) data.status = 'online';
          const body = req.method === 'HEAD' ? null : JSON.stringify(data);
          return new Response(body, {status: res.status, statusText: res.statusText, headers});
        }
      } catch (_) {}
    }
  }
  if (req.method === 'HEAD' || res.status === 204 || res.status === 304) {
    return new Response(null, {status: res.status, statusText: res.statusText, headers});
  }
  return new Response(res.body, {status: res.status, statusText: res.statusText, headers});
}
const __sectxtOriginal = {...__ozOrigDefault, fetch: __ozHealthHeadersFetch};
// security.txt (RFC 9116) — bloco inserido pelo lote securitytxt de 2026-12-21.
// Só responde GET/HEAD em /.well-known/security.txt; todo o resto passa para o handler original.
const __sectxtCorpo = "# Para relatar uma falha de segurança nesta API, escreva para o contato abaixo.\nContact: mailto:security@ozpro.com.br\nExpires: 2027-12-21T06:32:15.000Z\nPreferred-Languages: pt-BR, en\nCanonical: https://imei-pro-api.lukbras847.workers.dev/.well-known/security.txt\n";
async function __sectxtFetch(request, env, ctx) {
  try {
    if ((request.method === "GET" || request.method === "HEAD") && new URL(request.url).pathname === "/.well-known/security.txt") {
      return new Response(request.method === "HEAD" ? null : __sectxtCorpo, {
        status: 200,
        headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "public, max-age=86400" },
      });
    }
  } catch (e) { /* qualquer erro aqui cai para o handler original */ }
  return __sectxtOriginal.fetch(request, env, ctx);
}
// /fontes — bloco inserido pelo lote /fontes+Status de 2026-12-22 (criacao 14:31).
// So responde GET/HEAD em /fontes com a pagina de fontes; todo o resto,
// inclusive DELETE (405 da cadeia original), passa para o handler existente.
const __fontesOriginal = { ...__sectxtOriginal, fetch: __sectxtFetch };
const __FONTES_HTML = `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fontes • IMEI Pro</title><meta name="description" content="De onde vem o que a IMEI Pro responde: base própria de TAC no Supabase próprio, montada da base pública tac-database (MIT), com reserva na Osmocom TAC Database (CC-BY-SA v3.0) consultada na origem. Validação é só estrutural; bloqueio e roubo não são consultados.">
<style>
*{box-sizing:border-box}
:root{--forest-950:#0a1312;--forest-900:#0e1c19;--paper:#12201c;--paper2:#16261f;--mint:#a3e635;--mint-light:#d9f99d;--ink:#f3f6f4;--muted:#a7b8b1;--line:rgba(255,255,255,.08);--radius:14px}
body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:var(--forest-950);color:var(--ink);line-height:1.55}
a{color:var(--mint-light)}
main{max-width:820px;margin:0 auto;padding:28px 24px 48px}
.bar{display:flex;gap:16px;align-items:center;margin-bottom:8px;font-size:14px;font-weight:600}
h1{margin:8px 0 4px;font-size:30px;letter-spacing:-.02em}h2{margin:0 0 8px;font-size:19px}
.card{background:linear-gradient(180deg,var(--paper2),var(--paper));border:1px solid var(--line);border-radius:var(--radius);padding:18px;margin:14px 0}
p,li{color:var(--muted)} strong{color:var(--ink)}
code{font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:.92em}
footer{padding:20px 4px;color:var(--muted);font-size:12.5px}
</style></head><body><main>
<div class="bar"><a href="https://imei-pro-api.lukbras847.workers.dev/">← Ponte API</a><a href="https://ponteshub.com.br">Catálogo</a><a href="https://ponteshub.com.br/status">Status</a></div>
<h1>Fontes • IMEI Pro</h1>
<p>Esta página reúne de onde vem cada parte do que esta API responde. Marca e modelo vêm do TAC (os 8 primeiros dígitos do IMEI) e têm duas fontes, nesta ordem: a base própria gravada no armazenamento desta API e, para TAC fora dela, a base pública da Osmocom consultada na origem. O resto — dígito verificador, formato, tipo do número — é cálculo local, sem fonte externa.</p>
<div class="card"><h2>Base própria de TAC — gravada no Supabase próprio desta API</h2>
<p><strong>Fonte:</strong> base própria com <strong>277.523 registros</strong>, atualizada em <strong>2026-12-16</strong>, montada a partir da base pública <strong>tac-database</strong>, de licença <strong>MIT</strong>. É ela que responde primeiro nas rotas <code>GET /api/tac/{tac}</code> e na validação de IMEI: marca, modelo e variantes saem do registro gravado, sem chamada externa.</p>
<p><strong>Termo:</strong> a data e o total acima são os que o <code>GET /health</code> declara. Modelo recente pode não estar na base; nesse caso a resposta volta com marca e modelo <code>null</code> e o motivo, sem inventar nada.</p>
</div>
<div class="card"><h2>Osmocom TAC Database — reserva, consultada na origem</h2>
<p><strong>Fonte:</strong> <a href="http://tacdb.osmocom.org/">Osmocom TAC Database</a> (tacdb.osmocom.org), base pública colaborativa de TAC, licença <strong>CC-BY-SA v3.0</strong>. Quando o TAC não está na base própria, a API baixa o CSV público da fonte, com cache de 24 horas, procura só as linhas daquele TAC e responde com a atribuição à Osmocom no campo <code>fonteFabricante</code> da resposta. Nenhum dado dessa base é gravado nesta API nem neste worker; se a fonte falhar, vale o cache anterior, e sem cache a resposta declara que a fonte não respondeu.</p>
<p><strong>Termo:</strong> base colaborativa, pode estar desatualizada ou faltar para modelos recentes — a própria resposta declara isso quando usa a reserva.</p>
</div>
<div class="card"><h2>Validação estrutural — cálculo próprio, sem fonte externa</h2>
<p>IMEI e ICCID conferem por dígito verificador (Luhn), EID do eSIM por MOD 97-10, IMEISV e serial só pelo formato, e o reporting body (2 primeiros dígitos do TAC) por uma tabela curta de códigos públicos alocados pela GSMA, embutida no worker. O TAC <code>49015420</code> tem um registro local mínimo próprio: é o TAC do IMEI de exemplo clássico da literatura técnica (GSMA/Wikipedia), não um aparelho comercial. Nada disso consulta serviço externo e nenhum número validado é armazenado.</p>
</div>
<div class="card"><h2>O que não é fonte desta API</h2>
<p>Nenhum dado vem de Anatel, Detran, Senatran ou operadora. Bloqueio, roubo, restrição e garantia <strong>não são consultados</strong>: os canais oficiais <a href="https://www.gov.br/anatel/pt-br/assuntos/celular-legal/consulte-sua-situacao">Celular Legal (Anatel)</a> e <a href="https://celularseguro.mj.gov.br/">Celular Seguro</a> aparecem na página principal e no campo <code>consultaOficial</code> das respostas só como referência de onde conferir, sem envio do IMEI para lugar nenhum. Validade nesta API é só estrutural e não prova que o aparelho existe ou está ativo.</p>
<p>Página, spec e textos: implementação própria embutida no worker; tipografia pela pilha de fontes do sistema de quem abre.</p>
</div>
<footer>IMEI Pro • fontes conferidas no worker e no <code>/health</code> em 2026-12-22.</footer>
</main></body></html>
`;
async function __fontesFetch(request, env, ctx) {
  try {
    if ((request.method === "GET" || request.method === "HEAD") && new URL(request.url).pathname === "/fontes") {
      return new Response(request.method === "HEAD" ? null : __FONTES_HTML, {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    }
  } catch (e) { /* qualquer erro aqui cai para o handler original */ }
  return __fontesOriginal.fetch(request, env, ctx);
}
// --- lote filas 302/310/346 (2026-12-28): Content-Language pt-BR ---
// Wrapper mais externo: carimba Content-Language: pt-BR em toda resposta
// que ainda nao traz o header (padrao do rollout da fila 346 nas irmas).
// Corpo, status e demais headers intactos; em erro, devolve a resposta original.
async function __imeiCLFetch(request, env, ctx) {
  const res = await __fontesFetch(request, env, ctx);
  try {
    if (res.headers.get("Content-Language")) return res;
    const headers = new Headers(res.headers);
    headers.set("Content-Language", "pt-BR");
    if (res.status === 204 || res.status === 304) {
      return new Response(null, { status: res.status, statusText: res.statusText, headers });
    }
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
  } catch (e) { /* qualquer erro aqui devolve a resposta original */ }
  return res;
}
export default { ...__fontesOriginal, fetch: __imeiCLFetch };
