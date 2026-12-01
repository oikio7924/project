/* =====================================================================
   DAEYANG RMS 일반 화면 애니메이션 (관리자 화면 제외) — motion.css 짝
   ① 화면 전환(페이지·ajax로 들어온 내용 페이드인)
   ② 마우스 반응(CSS만)
   ③ 스크롤 등장(.artBoard·로그인 상자가 차례로 떠오름)
   ④ 숫자 올라가기(요약 숫자 0 → 값, 자동 새로고침 땐 생략)
   ⑤ 로딩 표시(화면 맨 위 진행 막대: ajax·페이지 이동)
   - <head>에서 읽힘. 오래된 브라우저도 돌도록 ES5만 사용
   - 어떤 오류가 나도 화면이 가려진 채 남지 않게: 숨김은 html.dy-motion일 때만, 2.5초 뒤 강제 표시
   ===================================================================== */
(function (window, document) {
	'use strict';

	var html = document.documentElement;
	var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (reduce || !document.addEventListener) return;           // 애니메이션 줄이기 설정 → 아무것도 안 함

	html.className += ' dy-motion';

	var REVEAL_SEL = '.artBoard, section.in_login';
	var NUM_SEL = '.all_status .num, .number > b, .num > b, span.num, p.num';
	var NUM_RE = /^\s*-?[\d,]+(\.\d+)?\s*$/;
	var ready = false;
	var t0 = new Date().getTime();

	/* 자동 새로고침(10분마다 location.reload)·F5 때는 숫자 올라가기 생략 */
	var isReload = false;
	try {
		var nav = window.performance && performance.getEntriesByType && performance.getEntriesByType('navigation')[0];
		isReload = nav ? nav.type === 'reload' : (window.performance && performance.navigation && performance.navigation.type === 1);
	} catch (e) { /* 무시 */ }

	/* ---------- ④ 숫자 올라가기 ---------- */
	function parseNum(text) {
		if (!NUM_RE.test(text)) return null;
		var t = text.replace(/[\s,]/g, '');
		var dot = t.indexOf('.');
		return { value: parseFloat(t), decimals: dot < 0 ? 0 : t.length - dot - 1, comma: text.indexOf(',') >= 0 };
	}
	function formatNum(v, decimals, comma) {
		var s = v.toFixed(decimals);
		if (!comma) return s;
		var p = s.split('.');
		p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
		return p.join('.');
	}
	function countUp(el, from, info, duration) {
		if (el.getAttribute('data-dy-counting')) return;
		var start = null, last = null, to = info.value;
		if (to === from) return;
		el.setAttribute('data-dy-counting', '1');
		function step(ts) {
			// 화면 쪽 스크립트가 값을 바꿨으면 손 떼기
			if (last !== null && el.textContent !== last) { el.removeAttribute('data-dy-counting'); return; }
			if (start === null) start = ts;
			var p = Math.min(1, (ts - start) / duration);
			var eased = 1 - Math.pow(1 - p, 3);
			last = formatNum(from + (to - from) * eased, info.decimals, info.comma);
			el.textContent = last;
			if (p < 1) window.requestAnimationFrame(step);
			else { el.textContent = formatNum(to, info.decimals, info.comma); el.removeAttribute('data-dy-counting'); }
		}
		window.requestAnimationFrame(step);
	}
	function numberTargets(root) {
		var list = root.querySelectorAll ? root.querySelectorAll(NUM_SEL) : [];
		var out = [];
		for (var i = 0; i < list.length; i++) {
			var el = list[i];
			if (el.children.length) continue;                     // 안에 태그가 있으면 건너뜀
			out.push(el);
		}
		return out;
	}
	/* 0으로 시작해서 화면 스크립트가 나중에 값을 넣는 칸(금일발전량 등): 처음 한 번만 0 → 값 */
	function watchLateFill(el) {
		if (!window.MutationObserver) return;
		var mo = new MutationObserver(function () {
			mo.disconnect();
			var info = parseNum(el.textContent);
			if (info && info.value !== 0) { el.textContent = formatNum(0, info.decimals, info.comma); countUp(el, 0, info, 800); }
		});
		mo.observe(el, { childList: true, characterData: true, subtree: true });
		setTimeout(function () { mo.disconnect(); }, 6000);
	}
	function runCountUp(root, duration) {
		if (!window.requestAnimationFrame) return;
		var els = numberTargets(root);
		for (var i = 0; i < els.length; i++) {
			var el = els[i], info = parseNum(el.textContent);
			if (!info) continue;
			if (info.value === 0) { watchLateFill(el); continue; }
			el.textContent = formatNum(0, info.decimals, info.comma);
			countUp(el, 0, info, duration);
		}
	}

	/* ---------- ③ 스크롤 등장 ---------- */
	var io = null, revealQueue = 0, revealTimer = null;
	function showReveal(el) {
		var delay = Math.min(revealQueue, 6) * 70;             // 한꺼번에 보일 땐 70ms씩 차례로
		revealQueue++;
		clearTimeout(revealTimer);
		revealTimer = setTimeout(function () { revealQueue = 0; }, 120);
		el.style.animationDelay = delay + 'ms';
		el.className += ' dy-in';
		el.addEventListener('animationend', function done() {
			el.removeEventListener('animationend', done);
			el.style.animationDelay = '';
			el.className = el.className.replace(/\s*\bdy-reveal\b|\s*\bdy-in\b/g, '');   // 끝나면 흔적 없이
		});
	}
	function setupReveal(root) {
		var list = root.querySelectorAll ? root.querySelectorAll(REVEAL_SEL) : [];
		for (var i = 0; i < list.length; i++) {
			var el = list[i];
			if (/\bdy-reveal\b/.test(el.className)) continue;
			el.className += ' dy-reveal';
			if (io) io.observe(el); else showReveal(el);
		}
	}
	if (window.IntersectionObserver) {
		io = new IntersectionObserver(function (entries) {
			for (var i = 0; i < entries.length; i++) {
				if (entries[i].isIntersecting) { io.unobserve(entries[i].target); showReveal(entries[i].target); }
			}
		}, { rootMargin: '0px 0px -40px 0px', threshold: 0.05 });
	}
	// 안전장치: 2.5초 뒤 아직 숨은 게 있으면 모두 보이기
	setTimeout(function () {
		var hidden = document.querySelectorAll('.dy-reveal:not(.dy-in)');
		for (var i = 0; i < hidden.length; i++) { if (io) io.unobserve(hidden[i]); hidden[i].className += ' dy-in'; }
	}, 2500);

	/* ---------- ① ajax로 새로 들어온 내용 페이드인 ---------- */
	var FADE_TAGS = { TR: 1, DIV: 1, ARTICLE: 1, SECTION: 1, TABLE: 1, UL: 1, FORM: 1 };
	function inChart(el) {
		for (var n = el; n && n !== document.body; n = n.parentNode) {
			if (n.getAttribute && (n.getAttribute('_echarts_instance_') || n.id === 'map' || /\bloading_box\b/.test(n.className))) return true;
		}
		return false;
	}
	function onAdded(node) {
		if (node.nodeType !== 1 || !FADE_TAGS[node.tagName] || node.id === 'dy-progress') return;
		if (inChart(node)) return;
		node.className += ' dy-new';
		node.addEventListener('animationend', function done() {
			node.removeEventListener('animationend', done);
			node.className = node.className.replace(/\s*\bdy-new\b/g, '');
		});
		setupReveal(node);
		if (!(isReload && new Date().getTime() - t0 < 3000)) runCountUp(node, 600);   // 자동 새로고침 직후 첫 상세 패널은 생략
	}
	if (window.MutationObserver) {
		var addMo = new MutationObserver(function (records) {
			if (!ready) return;
			for (var i = 0; i < records.length; i++) {
				var added = records[i].addedNodes;
				for (var j = 0; j < added.length; j++) onAdded(added[j]);
			}
		});
		document.addEventListener('DOMContentLoaded', function () {
			addMo.observe(document.body, { childList: true, subtree: true });
		});
	}

	/* ---------- ⑤ 로딩 표시 ---------- */
	var bar = null, pending = 0, trickle = null, width = 0, safety = null;
	function ensureBar() {
		if (bar || !document.body) return bar;
		bar = document.createElement('div');
		bar.id = 'dy-progress';
		document.body.appendChild(bar);
		return bar;
	}
	function startBar() {
		if (!ensureBar()) return;
		bar.className = 'on';
		width = Math.max(width, 15);
		bar.style.width = width + '%';
		clearInterval(trickle);
		trickle = setInterval(function () {
			width += (90 - width) * 0.08;                    // 90%까지 천천히
			bar.style.width = width + '%';
		}, 200);
		clearTimeout(safety);
		safety = setTimeout(finishBar, 10000);               // 파일 내려받기 등으로 안 끝나도 10초 뒤 닫기
	}
	function finishBar() {
		if (!bar) return;
		clearInterval(trickle);
		clearTimeout(safety);
		bar.className = 'on done';
		setTimeout(function () { if (pending === 0) { bar.className = ''; bar.style.width = '0'; width = 0; } }, 650);
	}
	window.addEventListener('beforeunload', function () { startBar(); });
	window.addEventListener('pageshow', function () { pending = 0; finishBar(); });   // 뒤로 가기로 돌아왔을 때

	/* ---------- 시작 ---------- */
	document.addEventListener('DOMContentLoaded', function () {
		setupReveal(document);
		if (!isReload) setTimeout(function () { runCountUp(document, 900); }, 120);
		// 화면에 따라 jQuery가 두 벌(2.1.1 + 3.x) 올라와 있어서 둘 다 연결
		var hooked = [];
		[window.jQuery, window.$].forEach(function (jq) {
			if (!jq || !jq.fn || hooked.indexOf(jq) >= 0) return;
			hooked.push(jq);
			jq(document).ajaxSend(function () { pending++; startBar(); });
			jq(document).ajaxComplete(function () { pending = Math.max(0, pending - 1); if (pending === 0) finishBar(); });
		});
		ready = true;                                            // 이 뒤로 들어오는 것(첫 상세 패널 ajax 포함)은 페이드인
	});
})(window, document);
