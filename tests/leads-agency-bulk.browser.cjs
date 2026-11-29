// Isolated UI regression: every API request is intercepted; nothing reaches a real CRM.
// Callcenter enters a list of people on behalf of an agency (emlakçı), and links a lead.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const origin = process.env.FRONTEND_URL || 'http://localhost:3000';

const agencies = [
  { id: 'agency-1', name: 'Fixture Emlak', city: 'Gazimağusa', status: 'ACTIVE' },
  { id: 'agency-2', name: 'Örnek Gayrimenkul', city: null, status: 'ACTIVE' },
];
const listRows = [
  { id: 'lead-a', fullName: 'Ajanslı Kişi', phone: '+905330000001', status: 'NEW', source: 'Acente: Fixture Emlak', agencyId: 'agency-1', agency: { id: 'agency-1', name: 'Fixture Emlak' } },
  { id: 'lead-b', fullName: 'Web Başvurusu', phone: '+905330000002', status: 'WORKING', source: 'Website' },
];

function bulkResponse(body) {
  const rows = body.rows.map((row, index) => {
    if (index === 1) return { index, fullName: row.fullName, phone: row.phone, email: row.email || null, status: 'EXISTING', existingLead: { id: 'lead-b', fullName: 'Web Başvurusu', status: 'WORKING', agencyName: null } };
    return { index, fullName: row.fullName, phone: row.phone, email: row.email || null, status: body.dryRun ? 'READY' : 'CREATED', ...(body.dryRun ? {} : { leadId: `new-${index}` }) };
  });
  const count = (s) => rows.filter((r) => r.status === s).length;
  return {
    dryRun: !!body.dryRun,
    agency: agencies.find((a) => a.id === body.agencyId) ? { id: body.agencyId, name: agencies.find((a) => a.id === body.agencyId).name } : null,
    source: body.source || 'Acente: Fixture Emlak',
    summary: { total: rows.length, ready: count('READY'), created: count('CREATED'), invalid: 0, duplicateInBatch: 0, existing: count('EXISTING') },
    rows,
  };
}

async function newContext(browser, role, requests) {
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 }, serviceWorkers: 'block' });
  await context.addInitScript((r) => {
    localStorage.setItem('accessToken', 'isolated-agency-bulk-test');
    localStorage.setItem('user', JSON.stringify({ id: 'fixture-user', name: 'Fixture', role: r }));
    localStorage.setItem('crm-locale', 'tr');
  }, role);
  await context.routeWebSocket('**/*', (s) => s.close());
  await context.route('**/*', async (route) => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin === origin && (url.pathname.startsWith('/_next/') || url.pathname.startsWith('/__nextjs') || !['fetch', 'xhr'].includes(req.resourceType()) || req.headers().rsc === '1')) return route.continue();
    const headers = { 'access-control-allow-origin': origin, 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,PATCH,OPTIONS' };
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    const pathname = url.pathname.replace(/^\/api(?=\/)/, '');
    const body = req.postData() ? JSON.parse(req.postData()) : null;
    requests.push({ method: req.method(), pathname, search: url.search, body });
    let data = {};
    if (req.method() === 'GET' && pathname === '/leads') {
      const agencyId = url.searchParams.get('agencyId');
      const items = agencyId ? listRows.filter((r) => (agencyId === 'any' ? r.agencyId : r.agencyId === agencyId)) : listRows;
      data = { items, total: items.length, totalPages: 1, page: 1, pageSize: 25 };
    } else if (req.method() === 'GET' && pathname === '/leads/agency-options') data = { items: agencies };
    else if (req.method() === 'POST' && pathname === '/leads/bulk') data = bulkResponse(body);
    else if (req.method() === 'GET' && pathname === '/leads/lead-b') data = { ...listRows[1], agencyId: null, agency: null, activities: [], stageHistory: [], createdAt: '2026-11-01T09:00:00Z' };
    else if (req.method() === 'PATCH' && pathname === '/leads/lead-b/core') data = { id: 'lead-b', agencyId: body.agencyId };
    else if (req.method() === 'GET' && pathname === '/agencies/agency-1') data = {
      id: 'agency-1', name: 'Fixture Emlak', status: 'ACTIVE', canEdit: true, canSeeContactDetails: true, notes: [], salesHistory: [],
      assignedSales: { id: 'fixture-user', name: 'Fixture', email: 'fixture@example.test' },
      leads: [
        { id: 'lead-a', fullName: 'Ajanslı Kişi', status: 'NEW', createdAt: '2026-11-29T09:00:00Z', assignedSalesId: null },
        { id: 'lead-c', fullName: 'Satışa Atanan', status: 'ASSIGNED', createdAt: '2026-11-28T09:00:00Z', assignedSalesId: 'fixture-user' },
      ],
      _count: { leads: 2 },
    };
    else if (pathname === '/meetings' || pathname === '/tasks') data = [];
    else if (pathname.startsWith('/users')) data = [];
    else if (pathname === '/notifications') data = [];
    else if (pathname === '/notifications/unread-count') data = { unread: 0 };
    else assert.equal(req.method(), 'GET', `unexpected mutation ${req.method()} ${pathname}`);
    return route.fulfill({ status: 200, headers, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return context;
}

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  try {
    const requests = [];
    const context = await newContext(browser, 'CALLCENTER', requests);
    const page = await context.newPage();
    await page.goto(origin + '/leads');
    await page.getByRole('link', { name: 'Ajanslı Kişi', exact: true }).waitFor();
    assert.equal(await page.getByTestId('lead-agency-badge').innerText(), 'Ajans: Fixture Emlak');

    // The single-lead form offers the agency picker without access to the agency module.
    await page.getByRole('button', { name: 'Yeni Lead' }).click();
    const createSelect = page.getByTestId('create-agency-select');
    await createSelect.waitFor();
    assert.equal(await createSelect.locator('option').count(), 3);
    await page.getByRole('button', { name: 'Kapat' }).click();

    // Bulk entry: choose the agency, paste the list, check, then add.
    await page.getByTestId('open-bulk-entry').click();
    await page.getByTestId('lead-bulk-entry').waitFor();
    assert.ok(await page.getByText('Ajans seçilmedi').isVisible());
    await page.getByPlaceholder('Ajans ara…').fill('fixture');
    assert.equal(await page.getByTestId('bulk-agency-select').locator('option').count(), 2);
    await page.getByTestId('bulk-agency-select').selectOption('agency-1');
    assert.equal(await page.getByText('Ajans seçilmedi').count(), 0);
    await page.getByTestId('bulk-paste').fill('Ad Soyad\tTelefon\tE-posta\tNot\nAyşe Yılmaz\t+90 533 111 22 33\tayse@example.test\t2+1\nWeb Başvurusu\t0533 000 00 02\t\t\nMehmet Kaya\t0533 444 55 66\t\tSunumda tanıştık');
    await page.getByText('3 satır okundu').waitFor();
    assert.ok(await page.getByTestId('bulk-create').isDisabled(), 'adding is only possible after a check');
    await page.getByTestId('bulk-check').click();
    await page.getByTestId('bulk-summary').waitFor();
    assert.match(await page.getByTestId('bulk-summary').innerText(), /2 kişi eklenecek · 1 kişi CRM'de zaten var/);
    assert.match(await page.getByTestId('bulk-summary').innerText(), /Ajans: Fixture Emlak/);
    assert.equal(await page.getByTestId('bulk-row-EXISTING').count(), 1);
    assert.match(await page.getByTestId('bulk-row-EXISTING').innerText(), /ajans bağlı değil/);

    // Editing after the check requires a new check.
    await page.getByTestId('bulk-paste').press('End');
    await page.getByTestId('bulk-paste').type(' ');
    await page.getByText('yeniden kontrol edin').waitFor();
    assert.ok(await page.getByTestId('bulk-create').isDisabled());
    await page.getByTestId('bulk-check').click();
    await page.getByRole('button', { name: '2 kişiyi ekle' }).click();
    await page.getByText('2 kişi eklendi. 1 satır atlandı.').waitFor();
    assert.equal(await page.getByTestId('bulk-row-CREATED').count(), 2);

    const bulkCalls = requests.filter((r) => r.pathname === '/leads/bulk');
    assert.equal(bulkCalls.length, 3);
    assert.deepEqual(bulkCalls.map((r) => r.body.dryRun), [true, true, false]);
    for (const call of bulkCalls) {
      assert.equal(call.body.agencyId, 'agency-1');
      assert.equal(call.body.rows.length, 3);
    }
    assert.deepEqual(bulkCalls[2].body.rows[0], { fullName: 'Ayşe Yılmaz', phone: '+90 533 111 22 33', email: 'ayse@example.test', notes: '2+1' });
    assert.ok(requests.filter((r) => r.pathname === '/leads').length >= 2, 'list refreshes after adding');

    // Referral partners tab and the agency filter narrow the list on the server.
    await page.getByTestId('open-bulk-entry').click();
    await page.getByRole('tab', { name: 'Referans Ortaklar' }).click();
    await page.getByRole('link', { name: 'Web Başvurusu', exact: true }).waitFor({ state: 'detached' });
    assert.equal(await page.getByRole('tab', { name: 'Referans Ortaklar' }).getAttribute('aria-selected'), 'true');
    assert.ok(requests.some((r) => r.pathname === '/leads' && r.search.includes('agencyId=any')));
    await page.getByTestId('agency-filter').selectOption('agency-2');
    await page.waitForTimeout(300);
    assert.ok(requests.some((r) => r.pathname === '/leads' && r.search.includes('agencyId=agency-2')));
    console.log('PASS: callcenter enters an agency list in bulk, sees skipped people, and filters by agency.');

    // An unattributed lead can be linked to an agency from its detail page.
    await page.goto(origin + '/leads/lead-b');
    await page.getByTestId('lead-agency').waitFor();
    assert.match(await page.getByTestId('lead-agency').innerText(), /Ajans bağlı değil/);
    await page.getByTestId('lead-agency-select').selectOption('agency-2');
    await page.getByRole('button', { name: 'Ajansa bağla' }).click();
    await page.getByText('Ajans bağlantısı kaydedildi.').waitFor();
    const patch = requests.find((r) => r.method === 'PATCH');
    assert.deepEqual(patch, { method: 'PATCH', pathname: '/leads/lead-b/core', search: '', body: { agencyId: 'agency-2' } });
    console.log('PASS: callcenter links an unattributed lead to an agency.');
    await context.close();

    // Sales users see agency labels but cannot bulk-enter.
    const salesRequests = [];
    const salesContext = await newContext(browser, 'SALES', salesRequests);
    const salesPage = await salesContext.newPage();
    await salesPage.goto(origin + '/leads');
    await salesPage.getByRole('link', { name: 'Ajanslı Kişi', exact: true }).waitFor();
    assert.equal(await salesPage.getByTestId('open-bulk-entry').count(), 0);
    console.log('PASS: sales users do not get the bulk entry button.');

    // The agency owner sees who the agency brought; only leads assigned to them are links.
    await salesPage.goto(origin + '/agencies/agency-1');
    const card = salesPage.getByTestId('agency-leads');
    await card.waitFor();
    assert.match(await card.innerText(), /Bu ajanstan gelen leadler/);
    assert.match(await card.innerText(), /2 lead/);
    assert.equal(await card.getByRole('link', { name: 'Satışa Atanan' }).count(), 1);
    assert.equal(await card.getByRole('link', { name: 'Ajanslı Kişi' }).count(), 0);
    assert.equal(await card.getByRole('link', { name: 'Lead listesinde aç' }).count(), 0);
    console.log('PASS: the agency page lists its leads with links limited to what the user may open.');
    await salesContext.close();
  } finally {
    await browser.close();
  }
})().catch((e) => { console.error(e); process.exitCode = 1; });
