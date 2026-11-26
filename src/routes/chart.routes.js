const { Router } = require('express');

const router = Router();

async function fetchBinance(path) {
  const response = await fetch(`https://api.binance.com/api/v3${path}`);
  if (!response.ok) throw new Error(`Binance trả về HTTP ${response.status}`);
  return response.json();
}

async function fetchBybitKlines(symbol, interval, limit) {
  const bybitInterval = {
    '1m': '1', '3m': '3', '5m': '5', '15m': '15', '30m': '30',
    '1h': '60', '2h': '120', '4h': '240', '1d': 'D', '1w': 'W'
  }[interval] || '15';
  const response = await fetch(`https://api.bybit.com/v5/market/kline?category=linear&symbol=${encodeURIComponent(symbol)}&interval=${bybitInterval}&limit=${limit}`);
  if (!response.ok) throw new Error(`Nguồn Bybit trả về HTTP ${response.status}`);
  const data = await response.json();
  if (data.retCode !== 0 || !Array.isArray(data.result?.list)) throw new Error('Nguồn Bybit không trả về dữ liệu nến');
  return data.result.list.map(item => ({
    time: Math.floor(Number(item[0]) / 1000),
    open: Number(item[1]),
    high: Number(item[2]),
    low: Number(item[3]),
    close: Number(item[4]),
    volume: Number(item[5] || 0)
  })).filter(candle => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite))
    .sort((left, right) => left.time - right.time);
}

async function fetchYahoo(symbol, interval) {
  const yahooInterval = {
    '1m': '1m', '3m': '5m', '5m': '5m', '15m': '15m', '30m': '30m',
    '1h': '60m', '2h': '60m', '4h': '60m', '1d': '1d', '1w': '1wk'
  }[interval] || '1m';
  const range = ['1m', '3m', '5m'].includes(interval) ? '7d' : '60d';
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/NQ%3DF?interval=${yahooInterval}&range=${range}&includePrePost=true`);
  if (!response.ok) throw new Error(`Nguồn NQ1! trả về HTTP ${response.status}`);
  const data = await response.json();
  const result = data.chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0];
  if (!result || !quote) throw new Error('Nguồn NQ1! không trả về dữ liệu nến');
  const candles = result.timestamp.map((time, index) => ({
    time,
    open: Number(quote.open[index]),
    high: Number(quote.high[index]),
    low: Number(quote.low[index]),
    close: Number(quote.close[index]),
    volume: Number(quote.volume[index] || 0)
  })).filter(candle => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite));
  return candles;
}

async function fetchYahooGold(interval) {
  const yahooInterval = {
    '1m': '1m', '3m': '5m', '5m': '5m', '15m': '15m', '30m': '30m',
    '1h': '60m', '2h': '60m', '4h': '60m', '1d': '1d', '1w': '1wk'
  }[interval] || '1m';
  const range = ['1m', '3m', '5m'].includes(interval) ? '7d' : '60d';
  const response = await fetch(`https://query1.finance.yahoo.com/v8/finance/chart/XAUUSD%3DX?interval=${yahooInterval}&range=${range}`);
  if (!response.ok) throw new Error(`Nguồn XAUUSDT trả về HTTP ${response.status}`);
  const data = await response.json();
  const result = data.chart?.result?.[0];
  const quote = result?.indicators?.quote?.[0];
  if (!result || !quote) throw new Error('Nguồn XAUUSDT không trả về dữ liệu nến');
  return result.timestamp.map((time, index) => ({
    time,
    open: Number(quote.open[index]),
    high: Number(quote.high[index]),
    low: Number(quote.low[index]),
    close: Number(quote.close[index]),
    volume: Number(quote.volume[index] || 0)
  })).filter(candle => [candle.open, candle.high, candle.low, candle.close].every(Number.isFinite));
}

function resampleCandles(candles, interval) {
  const seconds = {
    '1s': 1, '10s': 10, '30s': 30,
    '1m': 60, '3m': 180, '5m': 300, '15m': 900, '30m': 1800,
    '1h': 3600, '2h': 7200, '4h': 14400, '1d': 86400, '1w': 604800
  }[interval];
  if (!seconds) return candles;
  const grouped = new Map();
  for (const candle of candles) {
    const bucket = Math.floor(candle.time / seconds) * seconds;
    const item = grouped.get(bucket);
    if (!item) {
      grouped.set(bucket, { time: bucket, open: candle.open, high: candle.high, low: candle.low, close: candle.close, volume: candle.volume });
    } else {
      item.high = Math.max(item.high, candle.high);
      item.low = Math.min(item.low, candle.low);
      item.close = candle.close;
      item.volume += candle.volume;
    }
  }
  return [...grouped.values()].sort((left, right) => left.time - right.time);
}

function secondsForInterval(interval) {
  return interval === '1s' ? 1 : interval === '10s' ? 10 : interval === '30s' ? 30 : null;
}

function buildTradeCandles(trades, seconds) {
  const grouped = new Map();
  for (const trade of trades) {
    const tradeTime = Number(trade.T);
    const price = Number(trade.p);
    const quantity = Number(trade.q);
    if (!Number.isFinite(tradeTime) || !Number.isFinite(price) || !Number.isFinite(quantity)) continue;
    const bucket = Math.floor(tradeTime / 1000 / seconds) * seconds;
    const candle = grouped.get(bucket);
    if (!candle) {
      grouped.set(bucket, {
        time: bucket,
        open: price,
        high: price,
        low: price,
        close: price,
        volume: quantity,
        levels: [{ price, buy: trade.m ? 0 : quantity, sell: trade.m ? quantity : 0 }]
      });
    } else {
      candle.high = Math.max(candle.high, price);
      candle.low = Math.min(candle.low, price);
      candle.close = price;
      candle.volume += quantity;
      const level = candle.levels.find(item => item.price === price);
      if (level) {
        level.buy += trade.m ? 0 : quantity;
        level.sell += trade.m ? quantity : 0;
      } else {
        candle.levels.push({ price, buy: trade.m ? 0 : quantity, sell: trade.m ? quantity : 0 });
      }
    }
  }
  const candles = [...grouped.values()].sort((left, right) => left.time - right.time);
  if (candles.length < 2) return candles;
  const filled = [];
  for (let index = 0; index < candles.length - 1; index++) {
    filled.push(candles[index]);
    let nextTime = candles[index].time + seconds;
    while (nextTime < candles[index + 1].time) {
      const previous = candles[index];
      filled.push({
        time: nextTime,
        open: previous.close,
        high: previous.close,
        low: previous.close,
        close: previous.close,
        volume: 0,
        levels: []
      });
      nextTime += seconds;
    }
  }
  filled.push(candles[candles.length - 1]);
  return filled;
}

router.get('/symbols', async (_req, res, next) => {
  try {
    const data = await fetchBinance('/exchangeInfo');
    const cryptoSymbols = data.symbols
      .filter(item => item.status === 'TRADING' && item.quoteAsset === 'USDT')
      .map(item => item.symbol)
      .sort();
    const symbols = [
      ...cryptoSymbols,
      'XAUUSDT',
      'NQ1!'
    ];
    res.json({ symbols });
  } catch (error) {
    next(error);
  }
});

router.get('/klines', async (req, res, next) => {
  try {
    const symbol = String(req.query.symbol || 'BTCUSDT').toUpperCase();
    const interval = String(req.query.interval || '15m');
    const limit = Math.min(1000, Math.max(20, Number(req.query.limit) || 300));
    if (!/^[A-Z0-9!]{3,20}$/.test(symbol) || !/^(1s|10s|30s|1m|3m|5m|15m|30m|1h|2h|4h|6h|12h|1d|1w)$/.test(interval)) {
      return res.status(400).json({ error: 'Symbol hoặc khung thời gian không hợp lệ' });
    }
    if (symbol === 'NQ1!') {
      try {
        const sourceCandles = await fetchBybitKlines('NQUSDT', interval, limit);
        return res.json({ candles: sourceCandles, market: 'futures', source: 'Bybit', realtimeDelayed: false });
      } catch (error) {
        const candles = resampleCandles(await fetchYahoo('NQ=F', interval), interval).slice(-limit);
        return res.json({ candles, market: 'futures', source: 'Yahoo Finance', realtimeDelayed: true });
      }
    }
    if (symbol === 'XAUUSDT') {
      try {
        const proxySymbol = 'PAXGUSDT';
        const subMinuteSeconds = secondsForInterval(interval);
        if (subMinuteSeconds) {
          const lookbackSeconds = subMinuteSeconds * limit;
          const startTime = Date.now() - lookbackSeconds * 1000;
          const trades = await fetchBinance(
            `/aggTrades?symbol=${proxySymbol}&startTime=${startTime}&limit=${Math.min(1000, limit)}`
          );
          return res.json({
            candles: buildTradeCandles(trades, subMinuteSeconds),
            market: 'metals',
            source: 'Binance PAXG (gold proxy)',
            realtimeDelayed: false,
            syntheticRealtime: true
          });
        }
        const data = await fetchBinance(`/klines?symbol=${proxySymbol}&interval=${encodeURIComponent(interval === '1s' || interval === '10s' || interval === '30s' ? '1m' : interval)}&limit=${limit}`);
        const candles = resampleCandles(data.map(item => ({
          time: Math.floor(item[0] / 1000),
          open: Number(item[1]),
          high: Number(item[2]),
          low: Number(item[3]),
          close: Number(item[4]),
          volume: Number(item[5])
        })), interval).slice(-limit);
        return res.json({ candles, market: 'metals', source: 'Binance PAXG (tethered gold proxy)', realtimeDelayed: false });
      } catch (error) {
        const candles = resampleCandles(await fetchYahooGold(interval), interval).slice(-limit);
        return res.json({ candles, market: 'metals', source: 'Yahoo Finance (XAU/USD)', realtimeDelayed: true });
      }
    }
    const candleSeconds = secondsForInterval(interval);
    if (candleSeconds) {
      const lookbackSeconds = candleSeconds * Math.min(1000, limit);
      const startTime = Date.now() - lookbackSeconds * 1000;
      const trades = await fetchBinance(
        `/aggTrades?symbol=${encodeURIComponent(symbol)}&startTime=${startTime}&limit=${Math.min(1000, limit)}`
      );
      return res.json({
        candles: buildTradeCandles(trades, candleSeconds),
        syntheticRealtime: true
      });
    }
    const data = await fetchBinance(`/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`);
    res.json({
      candles: data.map(item => ({
        time: Math.floor(item[0] / 1000),
        open: Number(item[1]),
        high: Number(item[2]),
        low: Number(item[3]),
        close: Number(item[4]),
        volume: Number(item[5])
      }))
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
