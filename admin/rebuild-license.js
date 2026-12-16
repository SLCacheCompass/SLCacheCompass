import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const config = window.CACHE_COMPASS_ADMIN_CONFIG;
const drawer = document.querySelector('#customer-drawer');
const actions = drawer?.querySelector('.drawer-actions');

if (config && drawer && actions) {
  const supabase = createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { detectSessionInUrl: false } });
  const endpoint = `${config.supabaseUrl}/functions/v1/admin-rebuild-license`;

  const style = document.createElement('style');
  style.textContent = `
    .rebuild-backdrop{position:fixed;inset:0;z-index:1200;background:rgba(0,0,0,.72);display:grid;place-items:center;padding:18px}
    .rebuild-backdrop[hidden]{display:none}
    .rebuild-card{width:min(720px,96vw);max-height:90vh;overflow:auto;background:#0a1011;border:1px solid rgba(226,189,118,.46);border-radius:16px;padding:24px;box-shadow:0 28px 90px rgba(0,0,0,.6)}
    .rebuild-card h2{margin:3px 0 7px;color:#f2efe6}.rebuild-card .muted{color:#98a39e;font-size:12px;line-height:1.55}
    .rebuild-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}.rebuild-grid .full{grid-column:1/-1}
    .rebuild-grid label{display:flex;flex-direction:column;gap:5px;color:#cfd5d1;font-size:11px;font-weight:700;letter-spacing:.03em}
    .rebuild-grid input,.rebuild-grid select,.rebuild-grid textarea{box-sizing:border-box;width:100%;padding:10px 11px;background:#050b0c;color:#f2efe6;border:1px solid #35474b;border-radius:8px;font:inherit}.rebuild-grid textarea{min-height:72px;resize:vertical}
    .rebuild-warning{margin:14px 0;padding:11px 12px;border:1px solid rgba(226,189,118,.28);border-radius:9px;background:rgba(226,189,118,.055);color:#d8cfbc;font-size:12px;line-height:1.5}
    .rebuild-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}.rebuild-result{margin-top:15px;padding:13px;border:1px solid rgba(102,212,206,.3);border-radius:9px;background:rgba(102,212,206,.05);word-break:break-word}.rebuild-result code{color:#f2efe6;font-size:15px}
    @media(max-width:620px){.rebuild-grid{grid-template-columns:1fr}.rebuild-grid .full{grid-column:auto}.rebuild-actions{justify-content:flex-start;flex-wrap:wrap}}
  `;
  document.head.appendChild(style);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button gold';
  button.textContent = 'Rebuild / Reissue';
  button.title = 'Recover a paid kiosk key or rebuild an eligible license while preserving its purchase record.';
  actions.insertBefore(button, actions.querySelector('#drawer-purge-customer') || null);

  const modal = document.createElement('div');
  modal.className = 'rebuild-backdrop';
  modal.hidden = true;
  modal.innerHTML = `
    <section class="rebuild-card" role="dialog" aria-modal="true" aria-labelledby="rebuild-title">
      <p class="eyebrow">LICENSE REBUILD</p>
      <h2 id="rebuild-title">Rebuild & reissue license</h2>
      <p id="rebuild-description" class="muted">Choose an existing purchase to recover its original kiosk license key or rebuild an eligible non-kiosk license.</p>
      <div id="rebuild-warning" class="rebuild-warning">Review the original purchase before continuing.</div>
      <form id="rebuild-form">
        <div class="rebuild-grid">
          <label class="full">Existing purchase<select name="purchaseId" required></select></label>
          <label class="full">License to replace<select name="oldLicenseId" required></select></label>
          <label>Purchase source<select name="channel" required><option value="website_usd">Website USD</option><option value="second_life_marketplace">Second Life Marketplace</option><option value="linden_kiosk">Linden in-world kiosk</option><option value="manual">Manual</option><option value="promo">Promo / Comp</option></select></label>
          <label>License tier<select name="tier" required><option value="1">1 avatar</option><option value="3">3 avatars</option><option value="5">5 avatars</option><option value="10">10 avatars</option></select></label>
          <label>Email<input name="email" type="email" autocomplete="off"></label>
          <label>Avatar name<input name="avatarName" type="text" maxlength="100" autocomplete="off"></label>
          <label class="full">Primary avatar UUID<input name="avatarUuid" type="text" maxlength="36" autocomplete="off" spellcheck="false" placeholder="00000000-0000-0000-0000-000000000000"></label>
          <label class="full">Reason<textarea name="reason">Back Office rebuild/reissue</textarea></label>
          <label class="full"><span id="rebuild-confirm-label">Type REBUILD to confirm</span><input name="confirmation" type="text" autocomplete="off" required></label>
        </div>
        <p id="rebuild-message" class="message" role="status"></p>
        <div id="rebuild-result" class="rebuild-result" hidden></div>
        <div class="rebuild-actions"><button id="rebuild-cancel" class="button quiet" type="button">Cancel</button><button class="button gold" type="submit">Rebuild & Issue New Key</button></div>
      </form>
    </section>`;
  document.body.appendChild(modal);

  const form = modal.querySelector('#rebuild-form');
  const message = modal.querySelector('#rebuild-message');
  const resultBox = modal.querySelector('#rebuild-result');
  let currentCustomerId = null;
  let selectedPurchase = null;
  let selectedLicense = null;
  const submit = form.querySelector('button[type="submit"]');
  const warning = modal.querySelector('#rebuild-warning');
  const description = modal.querySelector('#rebuild-description');
  const confirmLabel = modal.querySelector('#rebuild-confirm-label');
  const cancelButton = modal.querySelector('#rebuild-cancel');

  button.addEventListener('click', open);
  modal.querySelector('#rebuild-cancel').addEventListener('click', close);
  modal.addEventListener('click', (event) => { if (event.target === modal) close(); });
  form.addEventListener('submit', rebuild);

  async function open() {
    button.disabled = true;
    try {
      message.textContent = 'Loading customer purchases…';
      resultBox.hidden = true;
      resultBox.textContent = '';
      selectedPurchase = null;
      selectedLicense = null;
      submit.disabled = true;
      cancelButton.textContent = 'Cancel';
      cancelButton.onclick = null;
      const identity = drawerIdentity();
      const customer = await resolveCustomer(identity);
      if (!customer) throw new Error('Could not uniquely match this customer record.');
      currentCustomerId = customer.id;
      modal.hidden = false;

      const preview = await call({ action: 'preview', customerId: customer.id });
      const purchases = preview.purchases || [];
      const licenses = preview.licenses || [];
      if (!purchases.length) throw new Error('This customer has no purchase record to rebuild from.');
      if (!licenses.length) throw new Error('This customer has no license record to replace.');

      const purchaseSelect = form.elements.purchaseId;
      purchaseSelect.replaceChildren(...purchases.map((p) => option(p.id, purchaseLabel(p))));
      const licenseSelect = form.elements.oldLicenseId;
      licenseSelect.replaceChildren(...licenses.map((l) => option(l.id, `License #${l.license_number ?? '—'} · ${l.tier} avatars · ${l.status} · ending ${l.key_last4 || '—'}`)));

      form.elements.email.value = preview.customer?.email || identity.email || '';
      form.elements.avatarName.value = preview.customer?.primary_avatar_name || identity.name || '';
      form.elements.avatarUuid.value = preview.customer?.primary_avatar_uuid || (isUuid(identity.uuid) ? identity.uuid : '');
      form.elements.reason.value = 'Back Office rebuild/reissue';
      form.elements.confirmation.value = '';
      prefillFromPurchase(purchases[0], licenses);
      purchaseSelect.onchange = () => { prefillFromPurchase(preview.purchases.find(p => p.id === purchaseSelect.value), preview.licenses); };
    } catch (error) {
      message.textContent = error?.message || 'Could not prepare the rebuild.';
    } finally {
      button.disabled = false;
    }
  }

  function prefillFromPurchase(purchase, licenses) {
    selectedPurchase = purchase || null;
    selectedLicense = null;
    resultBox.hidden = true;
    resultBox.textContent = '';
    submit.disabled = true;
    if (!purchase) { message.textContent = 'Select a purchase.'; return; }
    const kiosk = purchase.channel === 'linden_kiosk';
    const supported = ['linden_kiosk','website_usd','second_life_marketplace','manual','promo'];
    const linked = licenses.find(l => l.id === purchase.license_id && l.purchase_id === purchase.id);
    selectedLicense = linked || null;
    form.elements.channel.disabled = kiosk;
    form.elements.tier.disabled = kiosk;
    form.elements.oldLicenseId.disabled = kiosk;
    for (const field of ['email','avatarName','avatarUuid']) form.elements[field].readOnly = kiosk;
    if (supported.includes(purchase.channel)) form.elements.channel.value = purchase.channel;
    else form.elements.channel.value = '';
    form.elements.tier.value = String(purchase.license_tier || '');
    if (kiosk || purchase.purchaser_email) form.elements.email.value = purchase.purchaser_email || '';
    if (kiosk || purchase.purchaser_avatar_name) form.elements.avatarName.value = purchase.purchaser_avatar_name || '';
    if (kiosk || purchase.purchaser_avatar_uuid) form.elements.avatarUuid.value = purchase.purchaser_avatar_uuid || '';
    if (linked) form.elements.oldLicenseId.value = linked.id;
    else if (kiosk) form.elements.oldLicenseId.value = '';
    form.elements.confirmation.value = '';
    form.elements.reason.value = kiosk ? 'Back Office kiosk key recovery' : 'Back Office rebuild/reissue';
    confirmLabel.textContent = kiosk ? 'Type RECOVER to confirm' : 'Type REBUILD to confirm';
    submit.textContent = kiosk ? 'Recover Original Key' : 'Rebuild & Issue New Key';
    modal.querySelector('#rebuild-title').textContent = kiosk ? 'Recover in-world kiosk license' : 'Rebuild & reissue license';
    description.textContent = kiosk ? 'Recover the key from the original paid kiosk purchase. Nothing is reissued, invalidated, or removed.' : 'Use this when a customer/license record needs to be rebuilt from an existing purchase. The old operational license is removed and protected purchase evidence is retained.';
    warning.textContent = kiosk ? 'The original license, linked avatar, capacity and purchase history remain unchanged. Recovery is refused if the original key no longer matches the active license.' : 'This invalidates the old license key. The replacement key is shown only once after the rebuild.';
    if (!supported.includes(purchase.channel) || !['1','3','5','10'].includes(String(purchase.license_tier))) {
      message.textContent = 'This purchase source or tier is not supported.'; return;
    }
    if (kiosk && (!linked || linked.status !== 'active' || purchase.status !== 'paid' || !isUuid(purchase.purchaser_avatar_uuid))) {
      message.textContent = 'Recovery needs a paid purchase linked to its original active license and purchasing avatar.'; return;
    }
    submit.disabled = false;
    message.textContent = kiosk ? 'Review the original purchase, then type RECOVER.' : 'Review the retained purchase information, make any corrections, then type REBUILD.';
  }

  async function rebuild(event) {
    event.preventDefault();
    if (!currentCustomerId || !selectedPurchase || submit.disabled) return;
    const kiosk = selectedPurchase.channel === 'linden_kiosk';
    const payload = Object.fromEntries(new FormData(form));
    if (kiosk) {
      if (!selectedLicense) return;
      Object.assign(payload, { channel:'linden_kiosk', tier:String(selectedPurchase.license_tier), oldLicenseId:selectedLicense.id, avatarUuid:selectedPurchase.purchaser_avatar_uuid });
    }
    const phrase = kiosk ? 'RECOVER' : 'REBUILD';
    if (String(payload.confirmation || '').trim().toUpperCase() !== phrase) {
      message.textContent = 'Type '+phrase+' to confirm.';
      return;
    }
    if (payload.avatarUuid && !isUuid(payload.avatarUuid)) {
      message.textContent = 'The avatar UUID is not valid.';
      return;
    }
    if (!confirm(kiosk ? 'Recover the original license key from this paid kiosk purchase without changing the license?' : 'Replace the selected license with a fresh license key while retaining the original protected purchase record?')) return;
    submit.disabled = true;
    form.elements.purchaseId.disabled = true;
    cancelButton.disabled = true;
    message.textContent = kiosk ? 'Recovering original key…' : 'Rebuilding license…';
    try {
      const response = await call({ action:kiosk?'recover_kiosk':'rebuild', customerId:currentCustomerId, ...payload });
      if (!response.licenseKey || (kiosk ? response.recovered !== true : response.rebuilt !== true)) throw new Error('No confirmed result was returned.');
      const number = response.license?.license_number ?? '—';
      resultBox.hidden = false;
      resultBox.innerHTML = `<strong>${kiosk?'Original':'Replacement'} license #${escapeHtml(number)}</strong><br><code>${escapeHtml(response.licenseKey)}</code><br><span class="muted">${kiosk?'This is the verified existing key. Copy it for the confirmed customer.':'Copy this key now. Only its secure hash is stored.'}</span>`;
      message.textContent = kiosk ? 'Original key recovered. The existing license and purchase are unchanged.' : 'Rebuild complete. The old key is invalid and the retained purchase now points to the replacement license.';
      cancelButton.textContent = kiosk ? 'Close' : 'Close & Refresh';
      if (!kiosk) cancelButton.onclick = () => location.reload();
    } catch (error) {
      message.textContent = error?.message || (kiosk?'Could not recover the original key.':'Could not rebuild the license.');
      submit.disabled = false;
      form.elements.purchaseId.disabled = false;
    } finally {
      cancelButton.disabled = false;
    }
  }

  async function call(payload) {
    const { data } = await supabase.auth.getSession();
    if (!data.session) throw new Error('Your Back Office sign-in expired. Sign in again.');
    const r = await fetch(endpoint,{method:'POST',headers:{authorization:`Bearer ${data.session.access_token}`,'content-type':'application/json'},body:JSON.stringify(payload)});
    const b = await r.json().catch(()=>({}));
    if (!r.ok) throw new Error(b.detail || String(b.error || `Request failed (${r.status})`).replaceAll('_',' '));
    return b;
  }

  function close() {
    if (cancelButton.disabled) return;
    modal.hidden = true;
    currentCustomerId = null;
    selectedPurchase = null;
    selectedLicense = null;
    message.textContent = '';
    resultBox.hidden = true;
    resultBox.textContent = '';
    form.elements.purchaseId.disabled = false;
    form.reset();
  }

  function drawerIdentity() {
    const name = document.querySelector('#drawer-name')?.textContent?.trim() || '';
    const uuid = document.querySelector('#drawer-uuid')?.textContent?.trim() || '';
    let email = '';
    for (const chip of drawer.querySelectorAll('.summary-chip')) {
      if (chip.querySelector('span')?.textContent?.trim().toLowerCase() === 'email') {
        const value = chip.querySelector('strong')?.textContent?.trim() || '';
        if (value && value.toLowerCase() !== 'not recorded') email = value;
      }
    }
    return { name, uuid, email };
  }

  async function resolveCustomer(identity) {
    if (isUuid(identity.uuid)) {
      const {data,error}=await supabase.from('customers').select('id,email,primary_avatar_name,primary_avatar_uuid').eq('primary_avatar_uuid',identity.uuid).limit(2);
      if(error)throw error;if(data?.length===1)return data[0];
    }
    if (identity.email) {
      const {data,error}=await supabase.from('customers').select('id,email,primary_avatar_name,primary_avatar_uuid').ilike('email',identity.email).limit(2);
      if(error)throw error;if(data?.length===1)return data[0];
    }
    if (identity.name) {
      const {data,error}=await supabase.from('customers').select('id,email,primary_avatar_name,primary_avatar_uuid').eq('primary_avatar_name',identity.name).limit(2);
      if(error)throw error;if(data?.length===1)return data[0];
    }
    return null;
  }

  function purchaseLabel(p) {
    const amount = p.original_amount ?? p.amount;
    const currency = p.original_currency || p.currency || '';
    const date = p.paid_at || p.purchased_at || p.created_at;
    return `${human(p.channel)} · ${currency} ${amount ?? '—'} · ${date ? new Date(date).toLocaleDateString() : '—'} · Sale #${p.purchase_number ?? '—'}`;
  }
  function option(value,text){const el=document.createElement('option');el.value=value;el.textContent=text;return el;}
  function human(v){return String(v||'').replaceAll('_',' ').replace(/\b\w/g,c=>c.toUpperCase());}
  function isUuid(v){return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v||'').trim());}
  function escapeHtml(v){const d=document.createElement('div');d.textContent=String(v??'');return d.innerHTML;}
}
