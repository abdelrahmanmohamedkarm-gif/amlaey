// صفحة العميل
$('home').insertAdjacentHTML('beforeend', `
<section id="clientView" hidden>
  <button id="backBtn" type="button" class="plain">→ رجوع</button>
  <div class="stats" id="cInfo" style="white-space:pre-line;margin-top:12px"></div>
  <a id="cCall" class="call">📞 اتصال</a>
  <button id="visitBtn" type="button" class="plain">🚶 سجل زيارة النهارده</button>
  <form id="orderForm">
    <label for="amount">طلبية جديدة (بالجنيه)</label>
    <input id="amount" inputmode="decimal" required>
    <button id="orderBtn">➕ سجل الطلبية</button>
  </form>
  <p id="cMsg" role="status" style="color:#b3261e"></p>
  <strong>طلبيات الشهر</strong>
  <div id="orders"></div>
  <button id="editBtn" type="button" class="plain">✏️ تعديل البيانات</button>
  <form id="editForm" hidden>
    <label for="eName">الاسم</label><input id="eName" required>
    <label for="ePhone">التليفون</label><input id="ePhone" type="tel" required>
    <label for="eType">نوع النشاط</label><select id="eType"></select>
    <label for="eOther">لو أخرى، اكتب النشاط</label><input id="eOther">
    <label for="eAddress">العنوان</label><input id="eAddress">
    <label for="eNotes">ملاحظات</label><textarea id="eNotes" rows="3"></textarea>
    <button id="eSave">💾 حفظ التعديل</button>
  </form>
</section>`);

TYPES.forEach((t) => $('eType').add(new Option(t, t)));

let currentId = null;
const current = () => clients.find((c) => c.id === currentId);
const cairoDay = (date = new Date()) =>
  date.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

// نفس فلترة القائمة، علشان نعرف الكارت اللي اتضغط
function shownClients() {
  const q = digits($('search').value.trim()).toLowerCase();
  return clients.filter((c) =>
    (c.name.toLowerCase().includes(q) || c.phone.includes(q)) &&
    (!$('statusFilter').value || c.status === $('statusFilter').value) &&
    (!$('typeFilter').value || c.business_type === $('typeFilter').value));
}

$('list').addEventListener('click', (e) => {
  const card = e.target.closest('.client');
  if (!card || e.target.closest('a')) return;
  currentId = shownClients()[[...$('list').children].indexOf(card)].id;
  $('listView').hidden = true;
  $('clientView').hidden = false;
  $('editForm').hidden = true;
  $('orderForm').reset();
  $('cMsg').textContent = '';
  showClient();
});

// عرض بيانات العميل وطلبياته
async function showClient() {
  const c = current();
  if (!c) return;
  const from = c.last_order || cairoDay(new Date(c.created_at));
  const left = 7 - Math.round((Date.parse(cairoDay()) - Date.parse(from)) / 86400000);
  $('cInfo').textContent = [
    c.name + '  ' + ICONS[c.status] + ' ' + c.status,
    c.other_type || c.business_type,
    '📍 ' + (c.address || 'مفيش عنوان'),
    '📱 ' + c.phone,
    left > 0 ? '⏳ فاضل ' + left + ' يوم على مهلة الطلب' : '⚠️ عدى 7 أيام من غير طلب',
    'آخر زيارة: ' + (c.last_visit || 'لسه'),
    '💰 إجمالي الشهر: ' + (totals[c.id] || 0).toLocaleString('en') + ' ج',
    '📝 ' + (c.notes || 'مفيش ملاحظات')
  ].join('\n');
  $('cCall').href = 'tel:' + c.phone;

  const { data: { session } } = await db.auth.getSession();
  const { data: me } = await db.from('profiles')
    .select('is_admin').eq('id', session.user.id).single();
  const { data, error } = await db.from('orders').select('id, amount, order_date')
    .eq('client_id', c.id).gte('order_date', cairoDay().slice(0, 8) + '01')
    .order('order_date', { ascending: false });
  if (c.id !== currentId) return;
  $('orders').textContent = error ? 'مقدرتش أحمل الطلبيات'
    : data.length ? '' : 'مفيش طلبيات الشهر ده';
  (data || []).forEach((o) => {
    const row = document.createElement('div');
    row.className = 'client';
    row.textContent = o.order_date + '  —  ' + Number(o.amount).toLocaleString('en') + ' ج';
    if (me && me.is_admin) {
      const del = document.createElement('a');
      del.textContent = '🗑';
      del.href = '#';
      del.addEventListener('click', (e) => {
        e.preventDefault();
        if (confirm('تمسح الطلبية دي؟')) save(db.from('orders').delete().eq('id', o.id));
      });
      row.append(del);
    }
    $('orders').append(row);
  });
}

// تنفيذ أي حفظ وبعدين تحديث الصفحة
async function save(request) {
  $('cMsg').textContent = '';
  const { error } = await request;
  if (error) {
    $('cMsg').textContent = error.code === '23505'
      ? 'الرقم ده متسجل لعميل تاني' : 'محصلش حفظ: ' + error.message;
    return false;
  }
  await loadClients();
  await showClient();
  return true;
}

$('backBtn').addEventListener('click', () => {
  $('clientView').hidden = true;
  $('listView').hidden = false;
});

$('visitBtn').addEventListener('click', () =>
  save(db.from('clients').update({ last_visit: cairoDay() }).eq('id', currentId)));

$('orderForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const amount = Number(digits($('amount').value.trim()).replace('٫', '.'));
  if (!(amount > 0)) {
    $('cMsg').textContent = 'اكتب مبلغ صحيح';
    return;
  }
  $('orderBtn').disabled = true;
  if (await save(db.from('orders').insert({ client_id: currentId, amount }))) $('orderForm').reset();
  $('orderBtn').disabled = false;
});

$('editBtn').addEventListener('click', () => {
  const c = current();
  $('eName').value = c.name;
  $('ePhone').value = c.phone;
  $('eType').value = c.business_type;
  $('eOther').value = c.other_type || '';
  $('eAddress').value = c.address || '';
  $('eNotes').value = c.notes || '';
  $('editForm').hidden = !$('editForm').hidden;
});

$('editForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('eName').value.trim();
  const phone = digits($('ePhone').value).replace(/[^0-9+]/g, '');
  if (!name || phone.length < 8) {
    $('cMsg').textContent = 'اكتب الاسم ورقم تليفون صحيح';
    return;
  }
  const ok = await save(db.from('clients').update({
    name,
    phone,
    business_type: $('eType').value,
    other_type: $('eType').value === 'أخرى' ? $('eOther').value.trim() || null : null,
    address: $('eAddress').value.trim() || null,
    notes: $('eNotes').value.trim() || null
  }).eq('id', currentId));
  if (ok) $('editForm').hidden = true;
});

// مسح العميل (للمدير بس)
$('clientView').insertAdjacentHTML('beforeend',
  '<button id="deleteBtn" type="button" class="link" hidden>🗑 مسح العميل</button>');

$('list').addEventListener('click', async () => {
  $('deleteBtn').hidden = true;
  const { data: { session } } = await db.auth.getSession();
  const { data } = await db.from('profiles')
    .select('is_admin').eq('id', session.user.id).single();
  $('deleteBtn').hidden = !(data && data.is_admin);
});

$('deleteBtn').addEventListener('click', async () => {
  const c = current();
  if (!confirm('تمسح العميل "' + c.name + '" وكل طلبياته؟ المسح ده مفيهوش رجوع.')) return;
  const { error } = await db.from('clients').delete().eq('id', c.id);
  if (error) {
    $('cMsg').textContent = 'محصلش مسح: ' + error.message;
    return;
  }
  $('backBtn').click();
  loadClients();
});
