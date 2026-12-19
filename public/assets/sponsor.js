/* Support addresses and locally generated, scannable QR codes. */
(function () {
  const { esc, copyText, bootstrap } = window.Blog;
  const grid = document.getElementById('coin-grid');
  const en = document.documentElement.lang === 'en';
  const label = (zh, english) => en ? english : zh;

  function qrSvg(text) {
    if (typeof window.qrcode !== 'function') return '';
    try {
      const qr = window.qrcode(0, 'M');
      qr.addData(text); qr.make();
      // Keep a four-module quiet zone and square finder patterns. Gently rounded
      // data modules modernise the appearance without changing encoded content.
      const count=qr.getModuleCount(),quiet=4,parts=[];
      for(let y=0;y<count;y++)for(let x=0;x<count;x++){
        if(!qr.isDark(y,x))continue;
        const finder=(x<7&&y<7)||(x>=count-7&&y<7)||(x<7&&y>=count-7);
        parts.push(`<rect x="${x+quiet}" y="${y+quiet}" width="1" height="1"${finder?'':' rx=".12"'}/>`);
      }
      return `<svg class="qr-code" viewBox="0 0 ${count+quiet*2} ${count+quiet*2}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g>${parts.join('')}</g></svg>`;
    } catch { return ''; }
  }

  function card(m, i) {
    const hasChain = !!(m.chain || m.name);
    const chain = m.chain || m.name || label('网络', 'Network');
    return `
      <article class="coin-card" data-index="${i}">
        <div class="coin-card-top">
          <div><span class="coin-label">${label('链 / 网络', 'CHAIN / NETWORK')}</span><h2${hasChain ? ' data-no-translate' : ''}>${esc(chain)}</h2></div>
          <span class="coin-number" aria-hidden="true">${String(i + 1).padStart(2, '0')}</span>
        </div>
        <div class="coin-address"><span class="coin-label">${label('收款地址', 'WALLET ADDRESS')}</span><div class="addr" data-no-translate id="addr-${i}">${esc(m.address)}</div></div>
        <div class="coin-actions">
          <button class="btn btn-sm btn-primary" data-copy="${i}">${label('复制地址', 'Copy address')}</button>
          <button class="btn btn-sm" data-qr="${i}" aria-expanded="false" aria-controls="qr-${i}">${label('显示二维码', 'Show QR code')}</button>
        </div>
        <div class="qr-box" id="qr-${i}" hidden></div>
      </article>`;
  }

  (async () => {
    try {
      const data = await bootstrap();
      const sponsor = data.sponsor || {};
      document.title = `${label('赞助', 'Support')} · ${data.site?.title || label('我的博客', 'My Blog')}`;
      if (sponsor.intro) {
        const intro=document.getElementById('sponsor-intro');
        // The built-in default is UI copy; custom introductions remain as written.
        if(sponsor.intro !== '如果你觉得这里的内容对你有帮助，欢迎支持这个小站。') intro.setAttribute('data-no-translate','');
        else intro.removeAttribute('data-no-translate');
        intro.textContent=sponsor.intro;
      }
      const methods = (sponsor.methods || []).filter(m => m && m.address);
      grid.innerHTML = methods.length ? methods.map(card).join('') : `<div class="empty-state"><p>${label('还没有添加赞助地址。','No support addresses yet.')}</p></div>`;
      window.Blog.reveal(grid.querySelectorAll('.coin-card'));
      grid.addEventListener('click', e => {
        const copyBtn = e.target.closest('[data-copy]');
        if (copyBtn) { const m=methods[Number(copyBtn.dataset.copy)]; if(m?.address)copyText(m.address);return; }
        const btn=e.target.closest('[data-qr]'); if(!btn)return;
        const i=Number(btn.dataset.qr),box=document.getElementById(`qr-${i}`);
        if(box.hidden&&!box.hasChildNodes()){
          const svg=qrSvg(methods[i].address);
          if(svg)box.innerHTML=`<div class="qr-frame" role="img" aria-label="${esc(label('收款地址二维码','Wallet address QR code'))}">${svg}</div><p>${label('扫描前请确认链与地址','Verify network and address before sending')}</p>`;
          else box.textContent=label('二维码暂不可用，请复制地址。','QR code unavailable. Please copy the address.');
        }
        box.hidden=!box.hidden;btn.setAttribute('aria-expanded',String(!box.hidden));btn.textContent=box.hidden?label('显示二维码','Show QR code'):label('收起二维码','Hide QR code');
      });
    } catch(err) { grid.innerHTML=`<div class="empty-state"><p>${esc(err.message)}</p></div>`; }
  })();
})();
