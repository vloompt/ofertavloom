// Pós-reunião Vloom: o que acontece quando o Tiago diz porque é que um lead NÃO pediu proposta.
// Chega aqui pela página oferta.vloom.pt/pos-reuniao/, aberta no botão «2. Não pediu proposta»
// do email «💬 Aviso Pós-Reunião» do GHL (ordem dele, 10/12/2026).
//
//   bom                   → recuperação: etapa «Não Pediu Proposta», que arranca o
//                           «🤝 Compareceu Sem Pedir Proposta - Contorno de Objeções» (5 emails)
//   perfil|outra|dinheiro → lead mau: sai de TODAS as sequências e passa para «Para Nutrição
//                           Cruzeiro». Fica só com as newsletters (vão para a base inteira, sem filtro).
//
// Estado no Vercel Blob, sempre lido pela LISTAGEM (o conteúdo tem cache de CDN):
//   pr-pendente/<contactId>.json      página aberta e ainda sem escolha (a idade vem do uploadedAt)
//   pr-escolha/<contactId>/<ms>-<escolha>.json   uma por escolha; a mais recente é a que vale
const loja = require('./_blob.js');

const GHL = 'https://services.leadconnectorhq.com';
const CHAVE = '7mih4gks4wuabmi3kap2exag';
const PIPELINE = 'Un2h7k4hLMXrtz3t5MTe';
const ETAPA_NAO_PEDIU = '0b544147-a084-4f1a-b6ab-1c6c9fba962a';
const ETAPA_CRUZEIRO = '7a512be0-3efc-4c8b-8874-2d263c225c1c';
const WF_RECUPERACAO = '8b4d36b2-f25f-4b0f-bea0-18e4ff5e1c1f';

const ESCOLHAS = {
  bom: { mau: false, rotulo: 'Lead bom, recuperar', tag: 'nao-proposta-lead-bom' },
  perfil: { mau: true, rotulo: 'Fora do perfil', tag: 'lead-mau-fora-do-perfil' },
  outra: { mau: true, rotulo: 'Quer outra coisa que não vendemos', tag: 'lead-mau-quer-outra-coisa' },
  dinheiro: { mau: true, rotulo: 'Não tem dinheiro', tag: 'lead-mau-sem-dinheiro' },
};
const TAGS_ESCOLHA = Object.values(ESCOLHAS).map(e => e.tag).concat('lead-mau');

const H = () => ({
  Authorization: `Bearer ${process.env.GHL_PIT}`,
  Version: '2021-07-28',
  'Content-Type': 'application/json',
  Accept: 'application/json',
});
const loc = () => process.env.GHL_LOCATION_VLOOM;

async function ghl(metodo, caminho, corpo) {
  const r = await fetch(GHL + caminho, { method: metodo, headers: H(), body: corpo ? JSON.stringify(corpo) : undefined });
  const texto = await r.text();
  let j = null; try { j = JSON.parse(texto); } catch { /* corpo vazio */ }
  return { ok: r.ok, status: r.status, j, texto: texto.slice(0, 300) };
}

const idValido = c => typeof c === 'string' && /^[A-Za-z0-9]{10,40}$/.test(c);

async function contacto(c) {
  const r = await ghl('GET', `/contacts/${c}`);
  if (!r.ok || !r.j?.contact) return null;
  const k = r.j.contact;
  const nome = k.contactName || [k.firstName, k.lastName].filter(Boolean).join(' ') || k.email || 'este lead';
  return { id: c, nome, tags: k.tags || [] };
}

async function contactoPorEmail(email) {
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return null;
  const r = await ghl('GET', `/contacts/search/duplicate?locationId=${loc()}&email=${encodeURIComponent(email)}`);
  const id = r.j?.contact?.id;
  return id ? contacto(id) : null;
}

async function ultimaEscolha(c) {
  const blobs = await loja.listar(`pr-escolha/${c}/`, 200);
  if (!blobs.length) return null;
  const nome = b => b.pathname.split('/').pop().replace(/\.json$/, '');
  const ultimo = blobs.map(nome).sort().pop();
  const [ms, escolha] = ultimo.split('-');
  return { escolha, em: Number(ms) };
}

async function pendente(c) {
  return (await loja.listar(`pr-pendente/${c}.json`, 5)).find(b => b.pathname === `pr-pendente/${c}.json`) || null;
}

// A página abriu: se ainda não há escolha, fica marcada para o recurso das 24 horas.
async function marcarAberta(c, nome) {
  if (await ultimaEscolha(c)) return;
  if (await pendente(c)) return;
  await loja.escrever(`pr-pendente/${c}.json`, { nome, aberta: Date.now() });
}

async function oportunidade(c) {
  const r = await ghl('GET', `/opportunities/search?location_id=${loc()}&contact_id=${c}&pipeline_id=${PIPELINE}&limit=20`);
  const lista = r.j?.opportunities || [];
  return lista.sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0))[0] || null;
}

async function moverEtapa(c, etapa) {
  const op = await oportunidade(c);
  if (!op) return { semOportunidade: true };
  if (op.pipelineStageId === etapa) return { jaEstava: true, id: op.id };
  const r = await ghl('PUT', `/opportunities/${op.id}`, { pipelineId: PIPELINE, pipelineStageId: etapa });
  return { ok: r.ok, status: r.status, id: op.id, de: op.pipelineStageId };
}

// A reunião aconteceu: o compromisso mais recente que já começou passa a «showed»
// (era o que o antigo botão «Compareceu» fazia).
async function marcarCompareceu(c) {
  const r = await ghl('GET', `/contacts/${c}/appointments`);
  const evs = (r.j?.events || []).filter(e => new Date(e.startTime) <= new Date());
  const ev = evs.sort((a, b) => new Date(b.startTime) - new Date(a.startTime))[0];
  if (!ev) return { semCompromisso: true };
  if (ev.appointmentStatus === 'showed') return { jaEstava: true };
  const u = await ghl('PUT', `/calendars/events/appointments/${ev.id}`, { appointmentStatus: 'showed' });
  return { ok: u.ok, status: u.status };
}

async function tirarDeTodas(c) {
  const r = await ghl('GET', `/workflows/?locationId=${loc()}`);
  const wfs = (r.j?.workflows || []).filter(w => w.status === 'published').map(w => w.id);
  let tirados = 0;
  for (let i = 0; i < wfs.length; i += 10) {
    const lote = await Promise.all(wfs.slice(i, i + 10).map(id => ghl('DELETE', `/contacts/${c}/workflow/${id}`, {})));
    tirados += lote.filter(x => x.ok).length;
  }
  return { workflows: wfs.length, pedidosOk: tirados };
}

async function aplicar(c, escolha, origem = 'tiago') {
  const e = ESCOLHAS[escolha];
  if (!e) throw new Error('escolha desconhecida');
  const log = { escolha, origem };

  const tirar = TAGS_ESCOLHA.filter(t => t !== e.tag && !(e.mau && t === 'lead-mau'));
  await ghl('DELETE', `/contacts/${c}/tags`, { tags: tirar });
  const por = ['reunião-nao-proposta', e.tag].concat(e.mau ? ['lead-mau'] : []);
  log.tags = (await ghl('POST', `/contacts/${c}/tags`, { tags: por })).status;
  log.compareceu = await marcarCompareceu(c).catch(err => ({ erro: String(err) }));

  if (e.mau) {
    log.sequencias = await tirarDeTodas(c);
    log.etapa = await moverEtapa(c, ETAPA_CRUZEIRO);
  } else {
    log.etapa = await moverEtapa(c, ETAPA_NAO_PEDIU);
    // A mudança de etapa arranca a recuperação. Sem oportunidade, entra direto.
    if (log.etapa.semOportunidade || log.etapa.jaEstava) {
      log.recuperacao = (await ghl('POST', `/contacts/${c}/workflow/${WF_RECUPERACAO}`, {})).status;
    }
  }

  await loja.escrever(`pr-escolha/${c}/${Date.now()}-${escolha}.json`, { escolha, origem, log });
  const p = await pendente(c);
  if (p) await loja.apagar(p.url);
  console.log('pos-reuniao', c, JSON.stringify(log));
  return log;
}

module.exports = { CHAVE, ESCOLHAS, idValido, contacto, contactoPorEmail, ultimaEscolha, marcarAberta, aplicar };
