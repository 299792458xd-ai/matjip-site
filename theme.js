'use strict';
/* 화면 테마·글자 크기 — 첫 화면이 그려지기 전에 정함 (깜빡임 방지) */
(function () {
  const d = document.documentElement;
  let t = 'system', big = false;
  try { t = localStorage.getItem('matjip.theme') || 'system'; big = localStorage.getItem('matjip.big') === '1'; } catch (e) { }
  const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const apply = () => { d.dataset.theme = t === 'system' ? (mq && mq.matches ? 'dark' : 'light') : t; };
  apply(); if (big) d.classList.add('big');
  if (mq && mq.addEventListener) mq.addEventListener('change', () => { if (t === 'system') apply(); });
  window.setTheme = v => { t = v; try { localStorage.setItem('matjip.theme', v); } catch (e) { } apply(); };
  window.getTheme = () => t;
  window.setBig = on => { d.classList.toggle('big', on); try { localStorage.setItem('matjip.big', on ? '1' : '0'); } catch (e) { } };
})();
