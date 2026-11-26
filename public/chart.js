(function () {
  'use strict';

  const canvas = document.getElementById('chart-canvas');
  const ctx = canvas.getContext('2d');
  let symbol = 'BTCUSDT';
  let interval = '15m';
  let candles = [];
  let socket = null;
  let activeIndicators = new Set();
  let crosshair = null;
  let view = { start: 0, count: 120 };
  let drag = null;
  let verticalScale = 1;
  let priceOffset = 0;
  let followLive = true;
  let chartSource = 'Binance';

  const colors = {
    green: '#26a69a',
    red: '#ef5350',
    grid: '#262b31',
    text: '#787b86',
    blue: '#2962ff',
    orange: '#ff9800'
  };

  function init() {
    setupTheme();
    setupControls();
    loadSymbols();
    loadChart();
    window.setInterval(updateCandleCountdown, 250);
  }

  function setupTheme() {
    const saved = localStorage.getItem('theme') || 'dark';
    document.documentElement.dataset.theme = saved;
    document.getElementById('chart-theme').addEventListener('click', () => {
      const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = next;
      localStorage.setItem('theme', next);
      draw();
    });
  }

  function setupControls() {
    const symbolButton = document.getElementById('chart-symbol-button');
    const menu = document.getElementById('chart-symbol-menu');
    symbolButton.addEventListener('click', () => {
      menu.hidden = !menu.hidden;
      if (!menu.hidden) document.getElementById('chart-symbol-search').focus();
    });
    document.getElementById('chart-symbol-search').addEventListener('input', event => filterSymbols(event.target.value));

    document.getElementById('chart-timeframes').addEventListener('click', event => {
      const button = event.target.closest('[data-interval]');
      if (!button) return;
      interval = button.dataset.interval;
      document.querySelectorAll('#chart-timeframes button').forEach(item => item.classList.remove('active'));
      button.classList.add('active');
      verticalScale = 1;
      priceOffset = 0;
      followLive = true;
      syncFollowButton();
      loadChart();
    });

    document.querySelectorAll('.chart-watchlist button').forEach(button => {
      button.addEventListener('click', () => selectSymbol(button.dataset.symbol));
    });

    document.getElementById('chart-refresh').addEventListener('click', loadChart);
    document.getElementById('chart-fullscreen').addEventListener('click', () => {
      if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
      else document.exitFullscreen?.();
    });
    document.getElementById('chart-indicator-button').addEventListener('click', () => openModal('chart-indicator-modal'));
    document.getElementById('chart-pine-button').addEventListener('click', () => openModal('chart-pine-modal'));
    document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', () => closeModal(button.dataset.closeModal)));

    document.querySelectorAll('[data-indicator]').forEach(button => {
      button.addEventListener('click', () => toggleIndicator(button.dataset.indicator));
    });
    document.getElementById('chart-pine-file').addEventListener('change', loadPineFile);
    document.getElementById('chart-pine-save').addEventListener('click', savePineSource);
    document.getElementById('chart-reset-view').addEventListener('click', resetView);
    document.getElementById('chart-horizontal-out').addEventListener('click', () => zoomHorizontal('out'));
    document.getElementById('chart-horizontal-in').addEventListener('click', () => zoomHorizontal('in'));
    document.getElementById('chart-fit-all').addEventListener('click', fitAllCandles);
    document.getElementById('chart-vertical-in').addEventListener('click', () => {
      verticalScale = Math.max(0.35, verticalScale * 0.8);
      draw();
    });
    document.getElementById('chart-vertical-out').addEventListener('click', () => {
      verticalScale = Math.min(5, verticalScale * 1.25);
      draw();
    });
    const followButton = document.getElementById('chart-follow-live');
    followButton.classList.add('is-active');
    followButton.addEventListener('click', () => {
      followLive = !followLive;
      followButton.classList.toggle('is-active', followLive);
      if (followLive) resetView();
    });

    canvas.addEventListener('mousemove', event => {
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      crosshair = { x: localX, y: localY };

      if (drag && (event.buttons & 1) === 1) {
        if (drag.mode === 'price') {
          const delta = (drag.y - localY) / Math.max(1, rect.height - 168);
          priceOffset = drag.offset + delta * (drag.max - drag.min);
        } else if (drag.mode === 'pan') {
          const candleDelta = Math.round((drag.x - localX) / Math.max(4, (rect.width - 90) / view.count));
          view.start = Math.max(0, Math.min(Math.max(0, candles.length - view.count), drag.start + candleDelta));
          if (view.start < candles.length - view.count - 1) {
            followLive = false;
            syncFollowButton();
          }
        }
      } else if (drag) {
        drag = null;
        canvas.closest('.chart-stage')?.classList.remove('is-dragging', 'is-dragging-price');
      }
      draw();
    });
    canvas.addEventListener('mouseleave', () => { crosshair = null; if (!drag) draw(); });
    canvas.addEventListener('mousedown', event => {
      if (event.button !== 0) return;
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      const stage = canvas.closest('.chart-stage');
      if (localX >= rect.width - 82) {
        const visible = candles.slice(view.start, view.start + view.count);
        drag = {
          mode: 'price',
          y: localY,
          offset: priceOffset,
          min: Math.min(...visible.map(candle => candle.low)),
          max: Math.max(...visible.map(candle => candle.high))
        };
        stage.classList.add('is-dragging-price');
      } else {
        drag = { mode: 'pan', x: localX, start: view.start };
        stage.classList.add('is-dragging');
      }
      canvas.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    canvas.addEventListener('mouseup', event => {
      canvas.releasePointerCapture?.(event.pointerId);
      drag = null;
      canvas.closest('.chart-stage')?.classList.remove('is-dragging', 'is-dragging-price');
    });
    window.addEventListener('mouseup', () => {
      if (!drag) return;
      drag = null;
      canvas.closest('.chart-stage')?.classList.remove('is-dragging', 'is-dragging-price');
    });
    window.addEventListener('blur', () => {
      drag = null;
      canvas.closest('.chart-stage')?.classList.remove('is-dragging', 'is-dragging-price');
    });
    canvas.addEventListener('wheel', event => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      const localX = event.clientX - rect.left;
      const localY = event.clientY - rect.top;
      if (localX >= rect.width - 82) {
            zoomVerticalAt(localY, event.deltaY > 0 ? 1.12 : 0.89);
      } else {
        const oldCount = view.count;
        const next = Math.max(20, Math.min(candles.length || 500,
          event.deltaY > 0
            ? oldCount + Math.max(5, Math.round(oldCount * 0.12))
            : oldCount - Math.max(5, Math.round(oldCount * 0.12))));
        const anchorRatio = Math.max(0, Math.min(1, localX / Math.max(1, rect.width - 90)));
        const anchorIndex = view.start + anchorRatio * oldCount;
        view.count = next;
        view.start = Math.max(0, Math.min(Math.max(0, candles.length - next), Math.round(anchorIndex - anchorRatio * next)));
        followLive = view.start >= candles.length - view.count - 1;
        syncFollowButton();
      }
      draw();
    }, { passive: false });
    window.addEventListener('resize', resizeCanvas);
  }

  function openModal(id) { document.getElementById(id).hidden = false; }
  function closeModal(id) { document.getElementById(id).hidden = true; }
  function syncFollowButton() {
    document.getElementById('chart-follow-live')?.classList.toggle('is-active', followLive);
  }
  function zoomVerticalAt(localY, nextScale) {
    if (!candles.length) return;
    const rect = canvas.getBoundingClientRect();
    const rsiActive = activeIndicators.has('RSI');
    const right = 82;
    const bottom = rsiActive ? 132 : 28;
    const plot = { left: 8, top: 58, right: rect.width - right, bottom: rect.height - bottom };
    const visible = candles.slice(view.start, view.start + view.count);
    const lows = visible.map(candle => candle.low);
    const highs = visible.map(candle => candle.high);
    let min = Math.min(...lows);
    let max = Math.max(...highs);
    if (activeIndicators.has('BB')) {
      const bb = bollinger(visible);
      if (bb.length) {
        min = Math.min(min, ...bb.map(value => value.lower).filter(Number.isFinite));
        max = Math.max(max, ...bb.map(value => value.upper).filter(Number.isFinite));
      }
    }
    const padding = (max - min || max * 0.01) * 0.06;
    min -= padding;
    max += padding;
    const oldRange = max - min;
    const oldCenter = (max + min) / 2 + priceOffset;
    const oldMin = oldCenter - oldRange * verticalScale / 2;
    const oldMax = oldCenter + oldRange * verticalScale / 2;
    const anchorRatio = Math.max(0, Math.min(1, (localY - plot.top) / Math.max(1, plot.bottom - plot.top)));
    const anchorPrice = oldMax - anchorRatio * (oldMax - oldMin);
    const nextVerticalScale = Math.max(0.35, Math.min(5, verticalScale * nextScale));
    const newRange = oldRange * nextVerticalScale;
    const newMin = anchorPrice - (1 - anchorRatio) * newRange;
    const newMax = anchorPrice + anchorRatio * newRange;
    const newCenter = (newMin + newMax) / 2;
    verticalScale = nextVerticalScale;
    priceOffset = newCenter - (max + min) / 2;
  }
  function resetView() {
    verticalScale = 1;
    priceOffset = 0;
    if (candles.length) view = { start: Math.max(0, candles.length - view.count), count: view.count };
    followLive = true;
    syncFollowButton();
    draw();
  }
  function zoomHorizontal(direction) {
    if (!candles.length) return;
    const oldCount = view.count;
    const next = direction === 'out'
      ? Math.min(candles.length, oldCount + Math.max(10, Math.round(oldCount * 0.25)))
      : Math.max(20, oldCount - Math.max(10, Math.round(oldCount * 0.25)));
    const center = view.start + oldCount / 2;
    view.count = next;
    view.start = Math.max(0, Math.min(Math.max(0, candles.length - next), Math.round(center - next / 2)));
    followLive = view.start >= candles.length - view.count - 1;
    syncFollowButton();
    draw();
  }
  function fitAllCandles() {
    if (!candles.length) return;
    view.start = 0;
    view.count = candles.length;
    verticalScale = 1;
    priceOffset = 0;
    followLive = false;
    syncFollowButton();
    draw();
  }

  async function loadSymbols() {
    try {
      const response = await fetch('/api/chart/symbols');
      if (!response.ok) throw new Error('Không thể tải danh sách symbol');
      const data = await response.json();
      window.chartSymbols = data.symbols;
      filterSymbols('');
    } catch (error) {
      window.chartSymbols = ['BTCUSDT', 'ETHUSDT', 'BNBUSDT', 'SOLUSDT'];
      filterSymbols('');
    }
  }

  function filterSymbols(query) {
    const list = document.getElementById('chart-symbol-list');
    const symbols = (window.chartSymbols || []).filter(item => item.includes(query.toUpperCase())).slice(0, 100);
    list.innerHTML = symbols.map(item => `<button type="button" data-symbol="${item}">${item}</button>`).join('');
    list.querySelectorAll('button').forEach(button => button.addEventListener('click', () => {
      selectSymbol(button.dataset.symbol);
      document.getElementById('chart-symbol-menu').hidden = true;
    }));
  }

  function selectSymbol(nextSymbol) {
    symbol = nextSymbol;
    document.getElementById('chart-symbol-button').firstChild.textContent = `${symbol} `;
    loadChart();
  }

  async function loadChart() {
    document.getElementById('chart-status').textContent = 'Đang tải dữ liệu...';
    try {
      const response = await fetch(`/api/chart/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=500`);
      if (!response.ok) throw new Error('Không thể tải dữ liệu Binance');
      const data = await response.json();
      candles = data.candles;
      chartSource = data.source || 'Binance';
      verticalScale = 1;
      priceOffset = 0;
      followLive = true;
      view.count = Math.min(candles.length, interval === '1s' || interval === '10s' || interval === '30s' ? 240 : 120);
      view.start = Math.max(0, candles.length - view.count);
      syncFollowButton();
      resizeCanvas();
      connectSocket();
      document.getElementById('chart-status').textContent = data.realtimeDelayed
        ? `${chartSource} · dữ liệu chậm`
        : `Realtime · ${chartSource}`;
    } catch (error) {
      document.getElementById('chart-status').textContent = error.message;
    }
  }

  function connectSocket() {
    if (socket) socket.close();
    if (symbol === 'NQ1!') {
      socket = null;
      document.getElementById('chart-status').textContent = `${chartSource} · dữ liệu đang tải`;
      return;
    }
    if (symbol === 'XAUUSDT') {
      const subMinuteSeconds = { '1s': 1, '10s': 10, '30s': 30 }[interval];
      if (subMinuteSeconds) {
        socket = new WebSocket('wss://stream.binance.com:9443/ws/paxgusdt@aggTrade');
        socket.onopen = () => { document.getElementById('chart-status').textContent = `Realtime ${interval} · Binance PAXG`; };
        socket.onmessage = event => {
          const trade = JSON.parse(event.data);
          const tradeTime = Number(trade.T);
          const price = Number(trade.p);
          const quantity = Number(trade.q);
          if (!Number.isFinite(tradeTime) || !Number.isFinite(price) || !Number.isFinite(quantity)) return;
          const bucket = Math.floor(tradeTime / 1000 / subMinuteSeconds) * subMinuteSeconds;
          const last = candles[candles.length - 1];
          if (last && last.time === bucket) {
            last.high = Math.max(last.high, price);
            last.low = Math.min(last.low, price);
            last.close = price;
            last.volume = Number(last.volume || 0) + quantity;
          } else {
            candles.push({ time: bucket, open: price, high: price, low: price, close: price, volume: quantity, levels: [] });
          }
          if (candles.length > 500) candles.shift();
          if (followLive) view.start = Math.max(0, candles.length - view.count);
          draw();
        };
        socket.onclose = () => { document.getElementById('chart-status').textContent = 'Kết nối PAXG đã ngắt'; };
        socket.onerror = () => { document.getElementById('chart-status').textContent = 'Không thể kết nối PAXG realtime'; };
        return;
      }
      socket = null;
      document.getElementById('chart-status').textContent = `${chartSource} · dữ liệu đang tải`;
      return;
    }
    const subMinuteSeconds = { '1s': 1, '10s': 10, '30s': 30 }[interval];
    if (subMinuteSeconds) {
      socket = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@aggTrade`);
      socket.onopen = () => { document.getElementById('chart-status').textContent = `Realtime ${interval} · Binance`; };
      socket.onmessage = event => {
        const trade = JSON.parse(event.data);
        const tradeTime = Number(trade.T);
        const price = Number(trade.p);
        const quantity = Number(trade.q);
        if (!Number.isFinite(tradeTime) || !Number.isFinite(price) || !Number.isFinite(quantity)) return;
        const bucket = Math.floor(tradeTime / 1000 / subMinuteSeconds) * subMinuteSeconds;
        const last = candles[candles.length - 1];
        if (last && last.time === bucket) {
          last.high = Math.max(last.high, price);
          last.low = Math.min(last.low, price);
          last.close = price;
          last.volume = Number(last.volume || 0) + quantity;
        } else {
          candles.push({ time: bucket, open: price, high: price, low: price, close: price, volume: quantity });
        }
        if (candles.length > 500) candles.shift();
        if (followLive) view.start = Math.max(0, candles.length - view.count);
        draw();
      };
      socket.onclose = () => { document.getElementById('chart-status').textContent = 'Kết nối realtime đã ngắt'; };
      socket.onerror = () => { document.getElementById('chart-status').textContent = 'Không thể kết nối realtime'; };
      return;
    }
    socket = new WebSocket(`wss://stream.binance.com:9443/ws/${symbol.toLowerCase()}@kline_${interval}`);
    socket.onopen = () => { document.getElementById('chart-status').textContent = 'Realtime · Binance'; };
    socket.onmessage = event => {
      const message = JSON.parse(event.data);
      const k = message.k;
      const candle = {
        time: Math.floor(k.t / 1000),
        open: Number(k.o), high: Number(k.h), low: Number(k.l), close: Number(k.c), volume: Number(k.v)
      };
      const last = candles[candles.length - 1];
      if (last && last.time === candle.time) candles[candles.length - 1] = candle;
      else candles.push(candle);
      if (candles.length > 500) candles.shift();
      if (followLive) view.start = Math.max(0, candles.length - view.count);
      draw();
    };
    socket.onclose = () => { document.getElementById('chart-status').textContent = 'Kết nối realtime đã ngắt'; };
    socket.onerror = () => { document.getElementById('chart-status').textContent = 'Không thể kết nối realtime'; };
  }

  function resizeCanvas() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = rect.width * dpr;
    canvas.height = rect.height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    draw();
  }

  function draw() {
    if (!canvas || !candles.length) return;
    const rect = canvas.getBoundingClientRect();
    const width = rect.width;
    const height = rect.height;
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-bg').trim();
    ctx.fillRect(0, 0, width, height);

    const rsiActive = activeIndicators.has('RSI');
    const right = 82;
    const bottom = rsiActive ? 132 : 28;
    const plot = { left: 8, top: 58, right: width - right, bottom: height - bottom };
    const visible = candles.slice(view.start, view.start + view.count);
    const lows = visible.map(candle => candle.low);
    const highs = visible.map(candle => candle.high);
    let min = Math.min(...lows);
    let max = Math.max(...highs);
    if (activeIndicators.has('BB')) {
      const bb = bollinger(visible);
      if (bb.length) { min = Math.min(min, ...bb.map(v => v.lower).filter(Number.isFinite)); max = Math.max(max, ...bb.map(v => v.upper).filter(Number.isFinite)); }
    }
    const padding = (max - min || max * 0.01) * 0.06;
    min -= padding;
    max += padding;
    const originalRange = max - min;
    const center = (max + min) / 2 + priceOffset;
    min = center - originalRange * verticalScale / 2;
    max = center + originalRange * verticalScale / 2;
    const x = index => plot.left + (index + 0.5) * (plot.right - plot.left) / visible.length;
    const y = price => plot.top + (max - price) * (plot.bottom - plot.top) / (max - min);

    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-grid').trim() || colors.grid;
    ctx.lineWidth = 1;
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-text').trim();
    ctx.font = '11px Inter, sans-serif';
    for (let i = 0; i <= 10; i++) {
      const py = plot.top + i * (plot.bottom - plot.top) / 10;
      ctx.beginPath(); ctx.moveTo(plot.left, py); ctx.lineTo(plot.right, py); ctx.stroke();
      const price = max - i * (max - min) / 10;
      ctx.fillText(formatPrice(price), plot.right + 8, py + 4);
    }
    for (let i = 0; i <= 6; i++) {
      const px = plot.left + i * (plot.right - plot.left) / 6;
      ctx.beginPath(); ctx.moveTo(px, plot.top); ctx.lineTo(px, plot.bottom); ctx.stroke();
      const candleIndex = Math.round(i * (visible.length - 1) / 6);
      const candle = visible[candleIndex];
      if (candle) ctx.fillText(formatTime(candle.time), px - 18, height - (rsiActive ? 124 : 12));
    }

    const candleWidth = Math.max(0.5, Math.min(12, (plot.right - plot.left) / visible.length * 0.68));
    visible.forEach((candle, index) => {
      const px = x(index);
      const rising = candle.close >= candle.open;
      ctx.strokeStyle = rising ? colors.green : colors.red;
      ctx.fillStyle = rising ? colors.green : colors.red;
      ctx.beginPath(); ctx.moveTo(px, y(candle.high)); ctx.lineTo(px, y(candle.low)); ctx.stroke();
      const top = y(Math.max(candle.open, candle.close));
      const bodyHeight = Math.max(1, Math.abs(y(candle.open) - y(candle.close)));
      ctx.fillRect(px - candleWidth / 2, top, candleWidth, bodyHeight);
    });

    const lastVisible = visible[visible.length - 1];
    if (lastVisible) {
      const lastPriceY = y(lastVisible.close);
      ctx.strokeStyle = lastVisible.close >= lastVisible.open ? colors.green : colors.red;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(plot.left, lastPriceY);
      ctx.lineTo(plot.right, lastPriceY);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = lastVisible.close >= lastVisible.open ? colors.green : colors.red;
      ctx.fillRect(plot.right + 2, lastPriceY - 9, right - 4, 18);
      ctx.fillStyle = '#ffffff';
      ctx.font = '11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(formatPrice(lastVisible.close), plot.right + right / 2, lastPriceY + 4);
      ctx.textAlign = 'start';
    }

    if (activeIndicators.has('SMA')) drawLine(visible.map(v => v.close), sma(visible.map(v => v.close), 20), x, y, colors.orange);
    if (activeIndicators.has('EMA')) drawLine(visible.map(v => v.close), ema(visible.map(v => v.close), 20), x, y, colors.blue);
    if (activeIndicators.has('BB')) {
      const bb = bollinger(visible, 20, 2);
      drawValues(bb.map(v => v.upper), x, y, colors.blue);
      drawValues(bb.map(v => v.lower), x, y, '#9c27b0');
    }
    if (activeIndicators.has('HEATMAP')) drawHeatmap(visible, plot, y);
    if (activeIndicators.has('DELTA')) drawDelta(visible, plot, height);
    if (rsiActive) drawRSI(visible, height);

    if (crosshair) {
      ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-muted').trim();
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(crosshair.x, plot.top); ctx.lineTo(crosshair.x, plot.bottom); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(plot.left, crosshair.y); ctx.lineTo(plot.right, crosshair.y); ctx.stroke();
      ctx.setLineDash([]);
      const index = Math.max(0, Math.min(visible.length - 1, Math.floor((crosshair.x - plot.left) / ((plot.right - plot.left) / visible.length))));
      const candle = visible[index];
      if (candle) updateQuote(candle);
    } else {
      updateQuote(visible[visible.length - 1]);
    }
  }

  function drawLine(values, indicator, x, y, color) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    indicator.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      const px = x(index);
      const py = y(value);
      if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  function drawValues(values, x, y, color) {
    drawLine(values, values, x, y, color);
  }

  function drawHeatmap(visible, plot, y) {
    const levelRows = visible.flatMap(candle => candle.levels || []);
    if (!levelRows.length) return;
    const maxVolume = Math.max(...levelRows.map(level => level.buy + level.sell), 1);
    visible.forEach((candle, candleIndex) => {
      const levels = candle.levels || [];
      const stepX = (plot.right - plot.left) / visible.length;
      const startX = plot.left + candleIndex * stepX;
      levels.forEach(level => {
        const levelVolume = level.buy + level.sell;
        const alpha = Math.max(0.08, levelVolume / maxVolume * 0.75);
        ctx.fillStyle = level.buy >= level.sell
          ? `rgba(38, 166, 154, ${alpha})`
          : `rgba(239, 83, 80, ${alpha})`;
        ctx.fillRect(startX, y(level.price) - 2, stepX, 4);
      });
    });
  }

  function drawDelta(visible, plot, height) {
    const deltas = visible.map(candle => (candle.levels || []).reduce((sum, level) => sum + level.buy - level.sell, 0));
    const maxDelta = Math.max(...deltas.map(Math.abs), 1);
    const baseY = height - (activeIndicators.has('RSI') ? 132 : 20);
    visible.forEach((delta, index) => {
      if (!delta) return;
      const stepX = (plot.right - plot.left) / visible.length;
      const x = plot.left + (index + 0.5) * stepX;
      const barHeight = Math.max(2, Math.abs(delta) / maxDelta * 28);
      ctx.fillStyle = delta >= 0 ? colors.green : colors.red;
      ctx.fillRect(x - Math.min(stepX * 0.7, 5) / 2, delta >= 0 ? baseY - barHeight : baseY, Math.min(stepX * 0.7, 5), barHeight);
    });
  }

  function drawRSI(visible, height) {
    const top = height - 116;
    const bottom = height - 28;
    const values = rsi(visible.map(candle => candle.close), 14);
    ctx.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-grid').trim() || colors.grid;
    ctx.beginPath(); ctx.moveTo(8, top); ctx.lineTo(canvas.clientWidth - 82, top); ctx.moveTo(8, bottom); ctx.lineTo(canvas.clientWidth - 82, bottom); ctx.stroke();
    ctx.strokeStyle = colors.orange;
    ctx.beginPath();
    values.forEach((value, index) => {
      if (!Number.isFinite(value)) return;
      const px = 8 + (index + 0.5) * (canvas.clientWidth - 90) / visible.length;
      const py = top + (100 - value) * (bottom - top) / 100;
      if (index === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--chart-text').trim();
    ctx.fillText('RSI 14', 12, top - 6);
  }

  function sma(values, period) {
    return values.map((_, index) => index + 1 < period ? NaN : values.slice(index - period + 1, index + 1).reduce((sum, value) => sum + value, 0) / period);
  }

  function ema(values, period) {
    const result = [];
    const multiplier = 2 / (period + 1);
    values.forEach((value, index) => {
      if (index === 0) result.push(value);
      else result.push((value - result[index - 1]) * multiplier + result[index - 1]);
    });
    return result;
  }

  function bollinger(visible, period = 20, deviation = 2) {
    const values = visible.map(candle => candle.close);
    const averages = sma(values, period);
    return values.map((_, index) => {
      if (!Number.isFinite(averages[index])) return { upper: NaN, lower: NaN };
      const slice = values.slice(index - period + 1, index + 1);
      const variance = slice.reduce((sum, value) => sum + (value - averages[index]) ** 2, 0) / period;
      const standardDeviation = Math.sqrt(variance);
      return { upper: averages[index] + deviation * standardDeviation, lower: averages[index] - deviation * standardDeviation };
    });
  }

  function rsi(values, period) {
    const result = values.map(() => NaN);
    if (values.length <= period) return result;
    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= period; i++) {
      const change = values[i] - values[i - 1];
      gains += Math.max(change, 0);
      losses += Math.max(-change, 0);
    }
    let avgGain = gains / period;
    let avgLoss = losses / period;
    result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    for (let i = period + 1; i < values.length; i++) {
      const change = values[i] - values[i - 1];
      avgGain = (avgGain * (period - 1) + Math.max(change, 0)) / period;
      avgLoss = (avgLoss * (period - 1) + Math.max(-change, 0)) / period;
      result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
    }
    return result;
  }

  function toggleIndicator(name) {
    activeIndicators.has(name) ? activeIndicators.delete(name) : activeIndicators.add(name);
    document.getElementById('indicator-active').textContent = activeIndicators.size
      ? `Đang bật: ${[...activeIndicators].join(', ')}`
      : 'Chưa có chỉ báo nào được bật.';
    draw();
  }

  async function loadPineFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    document.getElementById('chart-pine-source').value = await file.text();
  }

  function savePineSource() {
    const source = document.getElementById('chart-pine-source').value.trim();
    if (!source) return;
    let indicators = [];
    try {
      indicators = JSON.parse(localStorage.getItem('taskflow_pine_indicators') || '[]');
    } catch (_) {}
    indicators.push({ name: `Pine ${indicators.length + 1}`, source, savedAt: new Date().toISOString() });
    localStorage.setItem('taskflow_pine_indicators', JSON.stringify(indicators.slice(-20)));
    closeModal('chart-pine-modal');
  }

  function updateQuote(candle) {
    if (!candle) return;
    const change = candle.close - candle.open;
    const percent = candle.open ? change / candle.open * 100 : 0;
    document.getElementById('chart-quote').innerHTML =
      `<strong>${symbol}</strong> · ${interval}<br>` +
      `O ${formatPrice(candle.open)} &nbsp; H ${formatPrice(candle.high)} &nbsp; L ${formatPrice(candle.low)} &nbsp; C ${formatPrice(candle.close)} &nbsp; ` +
      `<span style="color:${percent >= 0 ? colors.green : colors.red}">${percent >= 0 ? '+' : ''}${percent.toFixed(2)}%</span>`;
  }

  function formatPrice(value) {
    return Number(value).toLocaleString('en-US', { maximumFractionDigits: value < 1 ? 6 : 2 });
  }

  function formatTime(time) {
    const date = new Date(time * 1000);
    return interval.endsWith('d') || interval.endsWith('w')
      ? date.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' })
      : date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  }

  function updateCandleCountdown() {
    const countdown = document.getElementById('chart-candle-countdown');
    if (!countdown) return;
    const intervalSeconds = {
      '1s': 1, '10s': 10, '30s': 30,
      '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800,
      '1h': 3600, '2h': 7200, '4h': 14400, '6h': 21600, '12h': 43200,
      '1d': 86400, '1w': 604800
    }[interval];
    if (!intervalSeconds) {
      countdown.textContent = '--:--';
      return;
    }
    const nowSeconds = Date.now() / 1000;
    const remaining = intervalSeconds - (nowSeconds % intervalSeconds);
    const hours = Math.floor(remaining / 3600);
    const minutes = Math.floor((remaining % 3600) / 60);
    const seconds = Math.floor(remaining % 60);
    countdown.textContent = hours > 0
      ? `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
      : `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  document.addEventListener('DOMContentLoaded', init);
})();
