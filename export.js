// تقرير الشهر: تنزيل إكسيل ومسح (للمدير بس)
$('logoutBtn').insertAdjacentHTML('beforebegin', `
<div id="report" hidden>
  <label for="month">📊 تقرير الشهر</label>
  <input id="month" type="month">
  <button id="downloadBtn" type="button">⬇️ تنزيل شيت الإكسيل</button>
  <button id="purgeBtn" type="button" class="link" disabled>🗑 مسح طلبيات الشهر (بعد التنزيل)</button>
  <p id="rMsg" role="status"></p>
</div>`);

$('month').value = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);

let downloaded = null;

// الزرار يظهر للمدير بس
db.auth.onAuthStateChange((event, session) => setTimeout(async () => {
  $('report').hidden = true;
  if (!session) return;
  const { data } = await db.from('profiles')
    .select('is_admin').eq('id', session.user.id).single();
  $('report').hidden = !(data && data.is_admin);
}));

function monthOrders(month) {
  const [y, m] = month.split('-').map(Number);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
  return fetchAll(() => db.from('orders').select('id, client_id, amount, order_date')
    .gte('order_date', month + '-01').lt('order_date', next)
    .order('order_date').order('id'));
}

const fingerprint = (orders) =>
  JSON.stringify(orders.map((o) => [o.id, Number(o.amount), o.order_date]));

// شكل موحد لكل ورقة
function addSheet(book, name, columns, rows) {
  const sheet = book.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  sheet.columns = columns.map(([header, width]) => ({ header, width }));
  sheet.addRows(rows);
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: rows.length + 1, column: columns.length } };
  sheet.eachRow((row, n) => row.eachCell({ includeEmpty: true }, (cell) => {
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    const line = { style: 'thin', color: { argb: 'FFBFCBC6' } };
    cell.border = { top: line, bottom: line, left: line, right: line };
    if (n === 1) {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B6E4F' } };
    }
  }));
  return sheet;
}

function addTotal(sheet, column, value) {
  const row = sheet.addRow([]);
  row.getCell(1).value = 'الإجمالي';
  row.getCell(column).value = value;
  row.getCell(column).numFmt = '#,##0.00';
  row.font = { bold: true };
}

async function downloadReport() {
  const month = $('month').value;
  await loadClients();
  const orders = await monthOrders(month);
  const byId = new Map(clients.map((c) => [c.id, c]));
  const sum = orders.reduce((a, o) => a + Number(o.amount), 0);

  const book = new ExcelJS.Workbook();
  const summary = addSheet(book, 'العملاء', [
    ['الاسم', 22], ['التليفون', 16], ['نوع النشاط', 16], ['العنوان', 28], ['الحالة الحالية', 14],
    ['عدد الطلبيات', 14], ['إجمالي الشهر', 16], ['آخر زيارة', 14], ['ملاحظات', 32]
  ], clients.map((c) => {
    const own = orders.filter((o) => o.client_id === c.id);
    return [c.name, c.phone, c.other_type || c.business_type, c.address || '', c.status,
      own.length, own.reduce((a, o) => a + Number(o.amount), 0), c.last_visit || '', c.notes || ''];
  }));
  summary.getColumn(7).numFmt = '#,##0.00';
  addTotal(summary, 7, sum);

  const details = addSheet(book, 'الطلبيات', [
    ['التاريخ', 14], ['العميل', 22], ['التليفون', 16], ['المبلغ', 16]
  ], orders.map((o) => {
    const c = byId.get(o.client_id) || {};
    return [o.order_date, c.name || '', c.phone || '', Number(o.amount)];
  }));
  details.getColumn(4).numFmt = '#,##0.00';
  addTotal(details, 4, sum);

  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([await book.xlsx.writeBuffer()],
    { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
  link.download = 'amlaey-' + month + '.xlsx';
  link.click();
  downloaded = { month, print: fingerprint(orders) };
  $('purgeBtn').disabled = !orders.length;
  $('rMsg').textContent = '✅ نزل الملف، فيه ' + orders.length + ' طلبية. افتحه واتأكد منه';
}

$('downloadBtn').addEventListener('click', async () => {
  if (!$('month').value) return;
  $('downloadBtn').disabled = true;
  try {
    await downloadReport();
  } catch (error) {
    $('rMsg').textContent = 'محصلش تنزيل: ' + error.message;
  }
  $('downloadBtn').disabled = false;
});

$('month').addEventListener('change', () => {
  downloaded = null;
  $('purgeBtn').disabled = true;
  $('rMsg').textContent = '';
});

$('purgeBtn').addEventListener('click', async () => {
  if (!downloaded) return;
  const { month, print } = downloaded;
  try {
    // لو فيه تغيير بعد التنزيل، لازم تنزل تاني
    if (fingerprint(await monthOrders(month)) !== print) {
      $('purgeBtn').disabled = true;
      $('rMsg').textContent = 'الطلبيات اتغيرت بعد التنزيل، نزل الشيت تاني';
      return;
    }
    if (!confirm('فتحت الملف واتأكدت منه؟ هيتمسح كل طلبيات شهر ' + month + ' ومفيش رجوع.')) return;
    const { data, error } = await db.rpc('purge_month', { p_month: month + '-01' });
    if (error) throw error;
    downloaded = null;
    $('purgeBtn').disabled = true;
    $('rMsg').textContent = '✅ اتمسح ' + data + ' طلبية';
    loadClients();
  } catch (error) {
    $('rMsg').textContent = 'محصلش مسح: ' + error.message;
  }
});
