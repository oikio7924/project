/* 변경 이력 화면 (전체 발전소) */

document.addEventListener('DOMContentLoaded', async () => {
  const ok = await checkLogin();
  if (!ok) return;
  bindLogout();

  const $ = id => document.getElementById(id);
  const list = createHistList($('hist-list'), {
    showPlant: true,
    emptyText: '조건에 맞는 변경 이력이 없습니다.',
    onTotal: n => { $('hist-total').textContent = `총 ${n.toLocaleString()}건`; },
    onChanged: () => list.reload(),
  });

  const search = () => list.search({
    q: $('hist-q').value.trim(),
    from: $('hist-from').value,
    to: $('hist-to').value,
    type: $('hist-type').value,
  });

  const ymd = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const quick = [...document.querySelectorAll('.quick-btn[data-days]')];
  quick.forEach(btn => btn.addEventListener('click', () => {
    quick.forEach(b => b.classList.toggle('active', b === btn));
    if (btn.dataset.days === '') {
      $('hist-from').value = $('hist-to').value = '';
    } else {
      const from = new Date();
      from.setDate(from.getDate() - Number(btn.dataset.days));
      $('hist-from').value = ymd(from);
      $('hist-to').value = ymd(new Date());
    }
    search();
  }));
  ['hist-from', 'hist-to'].forEach(id => $(id).addEventListener('change', () => {
    quick.forEach(b => b.classList.remove('active'));
    search();
  }));
  $('hist-type').addEventListener('change', search);
  $('hist-search').addEventListener('click', search);
  $('hist-q').addEventListener('keydown', e => { if (e.key === 'Enter') search(); });

  search();
  document.addEventListener('plant-changed', () => list.reload());   // 다른 창에서 고친 것도 바로 보이게
});
