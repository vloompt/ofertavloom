// Inscrição na newsletter a partir do pop-up dos artigos do vloom.pt (Tiago, 31/12/2026).
// As newsletters da Vloom vão à base inteira do GHL: basta o contacto existir. A etiqueta serve para contar quantos vieram do blogue.
// Só responde ok:true com o contacto confirmado no GHL. Contacto que já existe NÃO muda de nome.
// Env: GHL_PIT, GHL_LOCATION_VLOOM
const GHL = 'https://services.leadconnectorhq.com';
const ORIGENS_OK = ['https://vloom.pt', 'https://www.vloom.pt'];
const TAG = 'newsletter-blogue';
const espera = ms => new Promise(r => setTimeout(r, ms));

// A conta cria sozinha um cartão em Venda › Chegada de Lead por cada contacto novo. Quem só quer a newsletter não é um lead:
// tira-se esse cartão, e só esse (contacto acabado de criar aqui, funil Venda, etapa Chegada de Lead, aberto, com minutos de vida).
async function limparCartao(pede, headers, locationId, id) {
  const venda = (await pede(`/opportunities/pipelines?locationId=${locationId}`)).pipelines.find(p => p.name.trim() === 'Venda');
  const etapa = venda?.stages.find(s => s.name.trim() === 'Chegada de Lead');
  if (!etapa) return console.error('newsletter-blogue: funil Venda ou etapa Chegada de Lead não encontrados');
  for (let i = 0; i < 10; i++) {
    await espera(2000);
    const o = ((await pede(`/opportunities/search?location_id=${locationId}&contact_id=${id}`)).opportunities || []).find(x =>
      x.contactId === id && x.pipelineId === venda.id && x.pipelineStageId === etapa.id && x.status === 'open' && Date.now() - Date.parse(x.createdAt) < 5 * 60e3);
    if (!o) continue;
    const r = await fetch(`${GHL}/opportunities/${o.id}`, { method: 'DELETE', headers });
    return console.log('newsletter-blogue: cartão', o.id, r.status);
  }
  console.log('newsletter-blogue: nenhum cartão apareceu para', id);
}

module.exports = async function handler(req, res) {
  const o = req.headers.origin || '';
  res.setHeader('Vary', 'Origin');
  if (ORIGENS_OK.includes(o)) res.setHeader('Access-Control-Allow-Origin', o);
  if (req.method !== 'POST') return res.status(405).json({ ok: false });
  if (!ORIGENS_OK.includes(o)) return res.status(403).json({ ok: false, error: 'origem não autorizada' });
  let b;
  try { b = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {}); } catch { return res.status(400).json({ ok: false }); }
  const nome = String(b.nome || '').trim().slice(0, 60), email = String(b.email || '').trim().toLowerCase().slice(0, 160);
  const pagina = String(b.pagina || '').slice(0, 300);
  if (!nome || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ ok: false, error: 'dados em falta' });

  const locationId = process.env.GHL_LOCATION_VLOOM;
  const headers = { Authorization: `Bearer ${process.env.GHL_PIT}`, Version: '2021-07-28', 'Content-Type': 'application/json' };
  const pede = async (caminho, corpo) => {
    const r = await fetch(GHL + caminho, corpo ? { method: 'POST', headers, body: JSON.stringify(corpo) } : { headers });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`${caminho.split('?')[0]} ${r.status} ${JSON.stringify(j).slice(0, 200)}`);
    return j;
  };
  try {
    const ja = await pede(`/contacts/search/duplicate?locationId=${locationId}&email=${encodeURIComponent(email)}`);
    let id = ja?.contact?.id;
    const novo = !id;
    if (novo) {
      const c = await pede('/contacts/upsert', { locationId, email, firstName: nome, source: 'Blogue vloom.pt · newsletter' });
      id = c?.contact?.id;
    }
    if (!id) throw new Error('sem contacto');
    await pede(`/contacts/${id}/tags`, { tags: [TAG] });
    await pede(`/contacts/${id}/notes`, { body: `Inscreveu-se na newsletter no blogue.\nNome que deixou: ${nome}\nArtigo: ${pagina}` }).catch(() => {});
    // A resposta segue já (o pop-up lê só o estado 200) e a limpeza corre antes de fechar a ligação.
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.write(JSON.stringify({ ok: true, novo }));
    if (novo) await limparCartao(pede, headers, locationId, id).catch(e => console.error('newsletter-blogue limpeza', String(e)));
    return res.end();
  } catch (e) {
    console.error('newsletter-blogue', String(e));
    return res.status(502).json({ ok: false });
  }
};
