// Market data. FX comes from Frankfurter (ECB reference rates, free, no key, CORS-enabled).
// Stock and ETF quotes come from Twelve Data, which needs a free API key set in Settings: Yahoo and
// most other free quote feeds block browser requests, so there is no key-less option from a static page.
// With Google Drive connected, Google Finance (through a spreadsheet) prices what those can't.
// Crypto comes from CoinGecko's public API (free, no key, CORS-enabled).

import { BASE } from './model.js';

const FX = 'https://api.frankfurter.dev/v2/rates';
const QUOTE = 'https://api.twelvedata.com/quote';
const SEARCH = 'https://api.twelvedata.com/symbol_search';

export const today = () => new Date().toISOString().slice(0, 10);

// Base-currency units per 1 unit of `currency` on `date`. Weekends and holidays resolve to the last
// published rate, which is what "daily exchange rate" means for ECB data.
export async function fetchRate(currency, date = today()) {
  if (currency === BASE) return 1;
  const url = `${FX}?date=${date}&base=${BASE}&quotes=${currency}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Exchange rate unavailable (${res.status})`);
  const rows = await res.json();
  const perBase = rows[0]?.rate;
  if (!perBase) throw new Error(`No ${currency} rate for ${date}`);
  return 1 / perBase;
}

// Daily rates for a date range in one request: { 'YYYY-MM-DD': rate } for each published day.
// Used to price many imported transactions at once instead of one request per date.
export async function fetchRateRange(currency, from, to) {
  const res = await fetch(`${FX}?from=${from}&to=${to}&base=${BASE}&quotes=${currency}`);
  if (!res.ok) throw new Error(`Exchange rates unavailable (${res.status})`);
  return Object.fromEntries((await res.json()).map((r) => [r.date, 1 / r.rate]));
}

// Search by ticker or name ("VWCE", "apple"). Works without an API key. Each match is one listing,
// so the same ETF appears once per exchange, with the currency it trades in there.
export async function searchSymbols(query, signal) {
  const res = await fetch(`${SEARCH}?symbol=${encodeURIComponent(query)}&outputsize=12`, { signal });
  if (!res.ok) throw new Error(`Search unavailable (${res.status})`);
  const { data = [] } = await res.json();
  return data.map((d) => ({
    symbol: d.symbol, name: d.instrument_name, exchange: d.exchange, mic: d.mic_code,
    type: d.instrument_type, country: d.country, currency: d.currency,
  }));
}

// Alpha Vantage prices listings that Twelve Data's free plan refuses (Xetra and other non-US
// exchanges). It names a listing by ticker plus an exchange suffix. DEX, LON and TRT are documented
// by Alpha Vantage; the others follow the same scheme and are unconfirmed.
const AV = 'https://www.alphavantage.co/query';
const AV_SUFFIX = { XETR: 'DEX', XFRA: 'FRK', XLON: 'LON', XPAR: 'PAR', XAMS: 'AMS', XTSE: 'TRT', XTSX: 'TRV' };

export const alphaVantageCovers = (mic) => mic in AV_SUFFIX;

// The free key takes one request a second (and 25 a day), so requests are spaced out, and one turned
// away for coming too soon is tried once more. Limits and key problems come back as 200 with an
// Information, Note or Error Message field; the daily limit gets a shorter message.
let avLast = 0;
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
async function avQuery(params) {
  for (let attempt = 0; ; attempt += 1) {
    const wait = avLast + 1200 - Date.now();
    if (wait > 0) await pause(wait);
    avLast = Date.now();
    const data = await (await fetch(`${AV}?${params}`)).json();
    const notice = data.Information || data.Note || data['Error Message'];
    if (!notice) return data;
    if (/1 request per second/i.test(notice)) {
      if (attempt === 0) { await pause(1500); continue; }
      throw new Error('Alpha Vantage turned the request away for coming too fast (the free key takes one a second). Try again in a moment.');
    }
    if (/per day/i.test(notice)) throw new Error('Alpha Vantage’s free limit of 25 requests a day is used up; it resets tomorrow.');
    throw new Error(notice);
  }
}

// Returns { price, date }: the date is the trading day the price is from. Alpha Vantage doesn't
// report a currency, so the listing's own is kept.
export async function fetchQuoteAV(symbol, mic, apiKey) {
  if (!apiKey) throw new Error('Add an Alpha Vantage API key in Settings to price this listing');
  const ticker = `${symbol}.${AV_SUFFIX[mic]}`;
  const data = await avQuery(`function=GLOBAL_QUOTE&symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(apiKey)}`);
  const quote = data['Global Quote'];
  const price = Number(quote?.['05. price']);
  if (!price) throw new Error(`Alpha Vantage has no price for ${ticker}`);
  return { price, date: quote['07. latest trading day'] || null, prevClose: Number(quote['08. previous close']) || null };
}

// Weekly closing prices for a listing, { 'YYYY-MM-DD': price }, as far back as the provider goes:
// Alpha Vantage for the non-US exchanges it covers, Twelve Data otherwise. One request each.
export async function fetchHistory(symbol, mic, { avKey, tdKey }) {
  if (alphaVantageCovers(mic)) {
    if (!avKey) throw new Error('Add an Alpha Vantage API key in Settings to load price history');
    const ticker = `${symbol}.${AV_SUFFIX[mic]}`;
    const data = await avQuery(`function=TIME_SERIES_WEEKLY&symbol=${encodeURIComponent(ticker)}&apikey=${encodeURIComponent(avKey)}`);
    const series = data['Weekly Time Series'];
    if (!series) throw new Error(`Alpha Vantage has no history for ${ticker}`);
    return Object.fromEntries(Object.entries(series).map(([date, v]) => [date, Number(v['4. close'])]).filter(([, v]) => v > 0));
  }
  if (!tdKey) throw new Error('Add a Twelve Data API key in Settings to load price history');
  const micParam = mic ? `&mic_code=${encodeURIComponent(mic)}` : '';
  const res = await fetch(`https://api.twelvedata.com/time_series?symbol=${encodeURIComponent(symbol)}${micParam}&interval=1week&outputsize=5000&apikey=${encodeURIComponent(tdKey)}`);
  const data = await res.json();
  if (data.status === 'error' || !Array.isArray(data.values)) throw new Error(data.message || `No history for ${symbol}`);
  return Object.fromEntries(data.values.map((v) => [v.datetime, Number(v.close)]).filter(([, v]) => v > 0));
}

// Returns { name, currency, price } for a listing. `mic` pins the exchange (e.g. XETR for Xetra).
export async function fetchQuote(symbol, apiKey, mic) {
  if (!apiKey) throw new Error('Add a Twelve Data API key in Settings to fetch prices');
  const micParam = mic ? `&mic_code=${encodeURIComponent(mic)}` : '';
  const res = await fetch(`${QUOTE}?symbol=${encodeURIComponent(symbol)}${micParam}&apikey=${encodeURIComponent(apiKey)}`);
  const data = await res.json();
  if (data.status === 'error' || !data.close) throw new Error(data.message || `No quote for ${symbol}`);
  return {
    name: data.name, currency: data.currency, price: Number(data.close), date: data.datetime?.slice(0, 10) || null,
    prevClose: Number(data.previous_close) || null,
  };
}

// Google Finance, alongside the providers above: GOOGLEFINANCE() in a spreadsheet of the user's
// (drive.js evaluateInSheet, passed in as `evaluate`). Current prices only, as Google doesn't let
// history be read this way. The prefixes below are Google's codes for each MIC; an unknown MIC
// leaves the ticker bare (fine for US ones).
const GOOGLE_PREFIX = {
  XNAS: 'NASDAQ', XNYS: 'NYSE', ARCX: 'NYSEARCA', XASE: 'NYSEAMERICAN', BATS: 'BATS',
  XETR: 'ETR', XFRA: 'FRA', XLON: 'LON', XPAR: 'EPA', XAMS: 'AMS', XBRU: 'EBR', XLIS: 'ELI',
  XMIL: 'BIT', XMAD: 'BME', XSWX: 'SWX', XWBO: 'VIE', XSTO: 'STO', XCSE: 'CPH', XHEL: 'HEL',
  XOSL: 'OSL', XTSE: 'TSE', XTSX: 'CVE', XASX: 'ASX', XHKG: 'HKG', XTKS: 'TYO',
};
// Google no longer prices many European ETFs in a spreadsheet on some exchanges (Xetra, Milan) but
// does on others (VWCE:AMS works where ETR:VWCE doesn't). A listing on one of these is also tried on
// the others, in this order, and taken only when it trades in the holding's currency.
const EURO_EXCHANGES = ['AMS', 'EPA', 'ETR', 'FRA', 'BIT', 'EBR', 'ELI', 'BME', 'VIE'];

// The tickers to try for a listing, best first: the one set on the holding (`own`: Google sometimes
// knows a fund by another ticker, SXR8 on Xetra as CSPX:AMS), its own exchange (Google takes
// EXCHANGE:TICKER and, for some listings, only TICKER:EXCHANGE), then the same ticker on the other
// euro exchanges.
export function googleTickers(symbol, mic, own) {
  if (own) return [{ ticker: own, home: true }];
  const home = GOOGLE_PREFIX[mic];
  if (!home) return [{ ticker: symbol, home: true }];
  const both = (p) => [`${p}:${symbol}`, `${symbol}:${p}`];
  const others = EURO_EXCHANGES.includes(home) ? EURO_EXCHANGES.filter((p) => p !== home) : [];
  return [...both(home).map((ticker) => ({ ticker, home: true })), ...others.flatMap(both).map((ticker) => ({ ticker, home: false }))];
}

// Returns { currency, price, date, ticker }: `ticker` is the one Google answered for. London listings
// come in pence (GBX), turned into pounds here. `currency` is the holding's, for other exchanges;
// `own` the holding's own Google ticker, if set.
export async function fetchQuoteGoogle(symbol, mic, currency, evaluate, own) {
  const candidates = googleTickers(symbol, mic, own);
  const rows = await evaluate(candidates.map(({ ticker }) => {
    const t = JSON.stringify(ticker);
    return [`=GOOGLEFINANCE(${t},"price")`, `=GOOGLEFINANCE(${t},"currency")`, `=TEXT(GOOGLEFINANCE(${t},"tradetime"),"yyyy-mm-dd")`,
      `=GOOGLEFINANCE(${t},"closeyest")`];
  }));
  const quotes = rows.map(([price, cur, date, prev], i) => {
    const pence = cur === 'GBX';
    return {
      ...candidates[i],
      price: pence ? Number(price) / 100 : Number(price),
      prevClose: Number(prev) > 0 ? (pence ? Number(prev) / 100 : Number(prev)) : null,
      currency: pence ? 'GBP' : (/^[A-Z]{3}$/.test(cur) ? cur : undefined),
      date: /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null,
    };
  });
  const q = quotes.find((x) => x.price > 0 && (x.home || (currency && x.currency === currency)));
  if (!q) throw new Error(`Google Finance has no price for ${candidates[0].ticker}`);
  return { price: q.price, prevClose: q.prevClose, currency: q.currency, date: q.date, ticker: q.ticker };
}

// Funds (named by ISIN) come from EODHD, through the database's fund_data function (schema.sql),
// as EODHD can't be called from a web page. `call(args)` runs it: rpc('fund_data', args).
export const FUND_MIC = 'EUFUND';
export const isIsin = (text) => /^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(String(text).trim().toUpperCase());

// What the fund is, as a search result ({ symbol, name, exchange, mic, type, country, currency }), or null.
// Without a currency in EODHD's data it's taken as EUR, and `currencyGuessed` says so.
export async function fundSearch(isin, call) {
  const list = await call({ p_isin: isin, p_kind: 'search' });
  const f = (Array.isArray(list) ? list : []).find((x) => x.Exchange === FUND_MIC) ?? (Array.isArray(list) ? list[0] : null);
  if (!f) return null;
  return { symbol: isin, name: f.Name, exchange: 'Funds (EODHD)', mic: FUND_MIC, type: f.Type || 'Fund', country: f.Country || isin.slice(0, 2), currency: f.Currency || 'EUR', currencyGuessed: !f.Currency };
}

// The latest price (NAV) from the last two weeks, and the one before it: { price, date, prevClose }.
export async function fundQuote(isin, call) {
  const rows = await call({ p_isin: isin, p_kind: 'prices' });
  const valid = (Array.isArray(rows) ? rows : []).filter((r) => Number(r.close) > 0);
  const last = valid.at(-1);
  if (!last) throw new Error(`EODHD has no recent price for ${isin}`);
  return { price: Number(last.close), date: last.date || null, prevClose: valid.length > 1 ? Number(valid.at(-2).close) : null };
}

// Daily prices ([{ date, close }]) as weekly ones (the last of each week), { 'YYYY-MM-DD': price }.
function weekly(rows) {
  const byWeek = new Map();
  for (const r of rows) {
    if (!(Number(r.close) > 0)) continue;
    const d = new Date(`${r.date}T00:00:00Z`);
    const monday = new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10);
    const had = byWeek.get(monday);
    if (!had || r.date > had[0]) byWeek.set(monday, [r.date, Number(r.close)]);
  }
  return Object.fromEntries(byWeek.values());
}

// Weekly prices (the last of each week), { 'YYYY-MM-DD': price }, as far back as EODHD goes.
export async function fundHistory(isin, call) {
  const rows = await call({ p_isin: isin, p_kind: 'prices', p_from: '2000-01-01' });
  const out = weekly(Array.isArray(rows) ? rows : []);
  if (!Object.keys(out).length) throw new Error(`EODHD has no history for ${isin}`);
  return out;
}

// Crypto, from CoinGecko. A coin is known by CoinGecko's id ("bitcoin"), kept on the holding as
// `coinId`; its ticker (BTC) is only shown. Priced in the holding's currency (EUR, USD…). The public
// API allows a few requests a minute, so refreshes ask once for every coin.
const COINGECKO = 'https://api.coingecko.com/api/v3';
export const CRYPTO_MIC = 'CRYPTO';
async function geckoJson(url, signal) {
  const res = await fetch(url, { signal });
  if (res.status === 429) throw new Error('CoinGecko is busy (too many requests a minute). Try again in a minute.');
  if (!res.ok) throw new Error(`CoinGecko unavailable (${res.status})`);
  return res.json();
}

// Coins matching a name or ticker ("bitcoin", "eth"), biggest first, as search results.
export async function cryptoSearch(query, signal) {
  const { coins = [] } = await geckoJson(`${COINGECKO}/search?query=${encodeURIComponent(query)}`, signal);
  return coins.slice(0, 5).map((c) => ({
    symbol: String(c.symbol).toUpperCase(), name: c.name, exchange: 'Crypto (CoinGecko)', mic: CRYPTO_MIC,
    type: 'Crypto', country: '', currency: 'EUR', coinId: c.id,
  }));
}

// Today's prices for several coins at once: { coinId → { price, date, prevClose } } in `currency`;
// a coin CoinGecko doesn't price is left out. `prevClose` is the price 24 hours before (crypto
// trades all day, so there is no close).
export async function cryptoQuotes(coinIds, currency) {
  const cur = currency.toLowerCase();
  const data = await geckoJson(`${COINGECKO}/simple/price?ids=${encodeURIComponent(coinIds.join(','))}&vs_currencies=${cur}&include_last_updated_at=true&include_24hr_change=true`);
  return Object.fromEntries(Object.entries(data).filter(([, v]) => v[cur] > 0).map(([id, v]) => [id, {
    price: v[cur], date: v.last_updated_at ? new Date(v.last_updated_at * 1000).toISOString().slice(0, 10) : null,
    prevClose: Number.isFinite(v[`${cur}_24h_change`]) ? v[cur] / (1 + v[`${cur}_24h_change`] / 100) : null,
  }]));
}

// Weekly prices for the last year, { 'YYYY-MM-DD': price }: the public API goes back 365 days.
export async function cryptoHistory(coinId, currency) {
  const { prices = [] } = await geckoJson(`${COINGECKO}/coins/${encodeURIComponent(coinId)}/market_chart?vs_currency=${currency.toLowerCase()}&days=365&interval=daily`);
  const out = weekly(prices.map(([ms, close]) => ({ date: new Date(ms).toISOString().slice(0, 10), close })));
  if (!Object.keys(out).length) throw new Error(`CoinGecko has no history for ${coinId}`);
  return out;
}
