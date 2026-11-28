/**
 * Template Resmi Expert Advisor (EA) MQL5 `TrawanganMT5Bridge.mq5`
 *
 * Menjalankan jembatan lokal ringan di terminal MetaTrader 5 Desktop (Windows / Wine Linux / macOS)
 * agar `trawangan` dapat:
 * 1. Membaca saldo, posisi, pending order, dan mengeksekusi order manual dengan ACK & pesan error asli MT5.
 * 2. Menyinkronkan simbol MarketWatch, candle historis (`CopyRates`), dan tick real-time (`SymbolInfoTick`).
 */

export function generateMt5ExpertAdvisorSource(
  port = 15555,
  localToken = 'trawangan-mt5-local'
): string {
  const safePort = Number.isInteger(port) && port > 0 && port <= 65535 ? port : 15555;
  const safeToken = (localToken || 'trawangan-mt5-local').replace(/["\r\n\\]/g, '');

  return `//+------------------------------------------------------------------+
//|                                         TrawanganMT5Bridge.mq5   |
//|        Jembatan Eksekusi & Data Feed Lokal Resmi trawangan       |
//|                    https://github.com/KaleksananBarqi/trawangan  |
//+------------------------------------------------------------------+
#property copyright "Copyright 2026 Kaleksanan Barqi Aji Massani (Apache-2.0)"
#property link      "https://github.com/KaleksananBarqi/trawangan"
#property version   "2.00"
#property description "Localhost Execution + MarketWatch + Live OHLCV/Tick Bridge for trawangan (Zero Cloud Relay)."

#include <Trade\\Trade.mqh>

input string InpBridgeUrl       = "http://127.0.0.1:${safePort}"; // Local Bridge Endpoint
input string InpSecretToken     = "${safeToken}";                 // Local Security Token (Match with trawangan Settings)
input int    InpPollMs          = 250;                            // Command & Tick Poll Interval (ms)
input int    InpSymbolSyncSec   = 20;                             // MarketWatch Symbol Sync Interval (sec)
input ulong  InpMagicNumber     = 20261124;                       // Magic Number for trawangan Manual Orders

CTrade ExtTrade;
datetime ExtLastSymbolSyncAt = 0;
string   ExtWatchSymbols[];

string EscapeJsonString(string raw)
{
   StringReplace(raw, "\\\\", "\\\\\\\\");
   StringReplace(raw, "\\"", "\\\\\\"");
   StringReplace(raw, "\\r", " ");
   StringReplace(raw, "\\n", " ");
   return raw;
}

int HttpPostJson(const string path, const string jsonBody, string &responseText, int timeoutMs = 1500)
{
   char data[];
   char result[];
   string resultHeaders;
   StringToCharArray(jsonBody, data, 0, WHOLE_ARRAY, CP_UTF8);
   if(ArraySize(data) > 0) ArrayResize(data, ArraySize(data) - 1);

   string headers = "Content-Type: application/json\\r\\nX-Trawangan-Token: " + InpSecretToken + "\\r\\n";
   ResetLastError();
   int res = WebRequest("POST", InpBridgeUrl + path, headers, timeoutMs, data, result, resultHeaders);
   if(ArraySize(result) > 0)
      responseText = CharArrayToString(result, 0, WHOLE_ARRAY, CP_UTF8);
   else
      responseText = "";
   return res;
}

void SendAckToTrawangan(const string cmdId, const bool ok, const ulong ticket, const uint retcode, const string message)
{
   if(cmdId == "") return;
   string payload = StringFormat(
      "{\\"cmdId\\":\\"%s\\",\\"ok\\":%s,\\"ticket\\":\\"%I64u\\",\\"retcode\\":%u,\\"message\\":\\"%s\\"}",
      EscapeJsonString(cmdId),
      ok ? "true" : "false",
      ticket,
      retcode,
      EscapeJsonString(message)
   );
   string dummy = "";
   HttpPostJson("/mt5-ack", payload, dummy, 1500);
}

void SyncMarketWatchSymbols()
{
   int total = SymbolsTotal(true);
   string arr = "[";
   bool first = true;
   for(int i = 0; i < total; i++)
   {
      string sym = SymbolName(i, true);
      if(sym == "") continue;
      string desc = SymbolInfoString(sym, SYMBOL_DESCRIPTION);
      long digits = SymbolInfoInteger(sym, SYMBOL_DIGITS);
      long spread = SymbolInfoInteger(sym, SYMBOL_SPREAD);
      double point = SymbolInfoDouble(sym, SYMBOL_POINT);
      double tickSize = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_SIZE);
      MqlTick tk;
      double bid = 0.0, ask = 0.0;
      if(SymbolInfoTick(sym, tk))
      {
         bid = tk.bid;
         ask = tk.ask;
      }
      if(!first) arr += ",";
      first = false;
      arr += StringFormat(
         "{\\"symbol\\":\\"%s\\",\\"description\\":\\"%s\\",\\"digits\\":%I64d,\\"point\\":%.8f,\\"tickSize\\":%.8f,\\"bid\\":%.6f,\\"ask\\":%.6f,\\"spread\\":%I64d}",
         EscapeJsonString(sym), EscapeJsonString(desc), digits, point, tickSize, bid, ask, spread
      );
   }
   arr += "]";
   string payload = "{\\"symbols\\":" + arr + "}";
   string resp = "";
   int code = HttpPostJson("/mt5-symbols", payload, resp, 2000);
   if(code == 200)
      ExtLastSymbolSyncAt = TimeCurrent();
}

int OnInit()
{
   ExtTrade.SetExpertMagicNumber(InpMagicNumber);
   EventSetMillisecondTimer(InpPollMs);
   SyncMarketWatchSymbols();
   Print("[trawangan MT5 Bridge] v2.00 Active & ready. URL=", InpBridgeUrl, " Magic=", InpMagicNumber);
   return(INIT_SUCCEEDED);
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   Print("[trawangan MT5 Bridge] Stopped.");
}

string BuildAccountSnapshotJson()
{
   string currency = AccountInfoString(ACCOUNT_CURRENCY);
   string server   = AccountInfoString(ACCOUNT_SERVER);
   double balance  = AccountInfoDouble(ACCOUNT_BALANCE);
   double equity   = AccountInfoDouble(ACCOUNT_EQUITY);
   double freeMgn  = AccountInfoDouble(ACCOUNT_MARGIN_FREE);
   long   leverage = AccountInfoInteger(ACCOUNT_LEVERAGE);

   string posJson = "[";
   int totalPos = PositionsTotal();
   bool firstPos = true;
   for(int i = 0; i < totalPos; i++)
   {
      ulong ticket = PositionGetTicket(i);
      if(ticket == 0) continue;
      string sym    = PositionGetString(POSITION_SYMBOL);
      long   ptype  = PositionGetInteger(POSITION_TYPE);
      string side   = (ptype == POSITION_TYPE_BUY) ? "LONG" : "SHORT";
      double vol    = PositionGetDouble(POSITION_VOLUME);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);
      double curPx  = PositionGetDouble(POSITION_PRICE_CURRENT);
      double pnl    = PositionGetDouble(POSITION_PROFIT);
      double sl     = PositionGetDouble(POSITION_SL);
      double tp     = PositionGetDouble(POSITION_TP);

      if(!firstPos) posJson += ",";
      firstPos = false;
      posJson += StringFormat(
         "{\\"ticket\\":%I64u,\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"volume\\":%.4f,\\"priceOpen\\":%.6f,\\"priceCurrent\\":%.6f,\\"profit\\":%.2f,\\"sl\\":%.6f,\\"tp\\":%.6f,\\"leverage\\":%I64d}",
         ticket, EscapeJsonString(sym), side, vol, openPx, curPx, pnl, sl, tp, leverage
      );
   }
   posJson += "]";

   string ordJson = "[";
   int totalOrd = OrdersTotal();
   bool firstOrd = true;
   for(int i = 0; i < totalOrd; i++)
   {
      ulong ticket = OrderGetTicket(i);
      if(ticket == 0) continue;
      string sym     = OrderGetString(ORDER_SYMBOL);
      long   otype   = OrderGetInteger(ORDER_TYPE);
      string side    = (otype == ORDER_TYPE_BUY_LIMIT || otype == ORDER_TYPE_BUY_STOP || otype == ORDER_TYPE_BUY_STOP_LIMIT) ? "BUY" : "SELL";
      string oType   = (otype == ORDER_TYPE_BUY_LIMIT || otype == ORDER_TYPE_SELL_LIMIT) ? "LIMIT" : "STOP";
      double price   = OrderGetDouble(ORDER_PRICE_OPEN);
      double vol     = OrderGetDouble(ORDER_VOLUME_CURRENT);
      double sl      = OrderGetDouble(ORDER_SL);
      double tp      = OrderGetDouble(ORDER_TP);

      if(!firstOrd) ordJson += ",";
      firstOrd = false;
      ordJson += StringFormat(
         "{\\"ticket\\":%I64u,\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"type\\":\\"%s\\",\\"price\\":%.6f,\\"volume\\":%.4f,\\"sl\\":%.6f,\\"tp\\":%.6f}",
         ticket, EscapeJsonString(sym), side, oType, price, vol, sl, tp
      );
   }
   ordJson += "]";

   return StringFormat(
      "{\\"currency\\":\\"%s\\",\\"server\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"freeMargin\\":%.2f,\\"positions\\":%s,\\"orders\\":%s}",
      EscapeJsonString(currency), EscapeJsonString(server), balance, equity, freeMgn, posJson, ordJson
   );
}

string ExtractJsonString(const string json, const string key)
{
   string pattern = "\\\\"" + key + "\\\\":\\\\"";
   int start = StringFind(json, pattern);
   if(start < 0) return "";
   start += StringLen(pattern);
   int end = StringFind(json, "\\\\"", start);
   if(end < 0) return "";
   return StringSubstr(json, start, end - start);
}

double ExtractJsonDouble(const string json, const string key)
{
   string pattern = "\\\\"" + key + "\\\\":";
   int start = StringFind(json, pattern);
   if(start < 0) return 0.0;
   start += StringLen(pattern);
   int endComma = StringFind(json, ",", start);
   int endBrace = StringFind(json, "}", start);
   int end = endComma;
   if(end < 0 || (endBrace >= 0 && endBrace < end)) end = endBrace;
   if(end < 0) end = StringLen(json);
   string raw = StringSubstr(json, start, end - start);
   StringTrimLeft(raw);
   StringTrimRight(raw);
   return StringToDouble(raw);
}

void UpdateWatchSymbolsFromJson(const string json)
{
   string pattern = "\\"watchSymbols\\":[";
   int start = StringFind(json, pattern);
   if(start < 0) return;
   start += StringLen(pattern);
   int end = StringFind(json, "]", start);
   if(end < 0) return;
   string inner = StringSubstr(json, start, end - start);
   StringTrimLeft(inner);
   StringTrimRight(inner);
   if(inner == "")
   {
      ArrayResize(ExtWatchSymbols, 0);
      return;
   }
   string rawItems[];
   int n = StringSplit(inner, ',', rawItems);
   ArrayResize(ExtWatchSymbols, 0);
   for(int i = 0; i < n; i++)
   {
      string item = rawItems[i];
      StringReplace(item, "\\"", "");
      StringTrimLeft(item);
      StringTrimRight(item);
      if(item != "")
      {
         int sz = ArraySize(ExtWatchSymbols);
         ArrayResize(ExtWatchSymbols, sz + 1);
         ExtWatchSymbols[sz] = item;
      }
   }
}

void SendWatchedTicks()
{
   int total = ArraySize(ExtWatchSymbols);
   if(total <= 0) return;
   string arr = "[";
   bool first = true;
   for(int i = 0; i < total; i++)
   {
      string sym = ExtWatchSymbols[i];
      if(!SymbolSelect(sym, true)) continue;
      MqlTick tk;
      if(!SymbolInfoTick(sym, tk)) continue;
      if(!first) arr += ",";
      first = false;
      long tMs = (long)tk.time_msc;
      if(tMs <= 0) tMs = (long)tk.time * 1000;
      arr += StringFormat(
         "{\\"symbol\\":\\"%s\\",\\"timeMs\\":%I64d,\\"bid\\":%.6f,\\"ask\\":%.6f,\\"last\\":%.6f,\\"volume\\":%.2f}",
         EscapeJsonString(sym), tMs, tk.bid, tk.ask, (tk.last > 0.0 ? tk.last : tk.bid), (double)tk.volume_real
      );
   }
   arr += "]";
   if(first) return;
   string dummy = "";
   HttpPostJson("/mt5-ticks", "{\\"ticks\\":" + arr + "}", dummy, 1000);
}

ENUM_TIMEFRAMES MapTimeframeString(string tf)
{
   StringTrimLeft(tf);
   StringTrimRight(tf);
   if(tf == "1m" || tf == "M1" || tf == "1") return PERIOD_M1;
   if(tf == "3m" || tf == "M3" || tf == "3") return PERIOD_M3;
   if(tf == "5m" || tf == "M5" || tf == "5") return PERIOD_M5;
   if(tf == "15m" || tf == "M15" || tf == "15") return PERIOD_M15;
   if(tf == "30m" || tf == "M30" || tf == "30") return PERIOD_M30;
   if(tf == "1h" || tf == "H1" || tf == "60") return PERIOD_H1;
   if(tf == "2h" || tf == "H2" || tf == "120") return PERIOD_H2;
   if(tf == "4h" || tf == "H4" || tf == "240") return PERIOD_H4;
   if(tf == "6h" || tf == "H6" || tf == "360") return PERIOD_H6;
   if(tf == "12h" || tf == "H12" || tf == "720") return PERIOD_H12;
   if(tf == "1D" || tf == "D1" || tf == "1d" || tf == "D") return PERIOD_D1;
   if(tf == "1W" || tf == "W1" || tf == "1w" || tf == "W") return PERIOD_W1;
   if(tf == "1M" || tf == "MN1" || tf == "M") return PERIOD_MN1;
   return PERIOD_M15;
}

void ExecuteCopyRatesCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   string sym   = ExtractJsonString(respText, "symbol");
   string tfStr = ExtractJsonString(respText, "timeframe");
   int    count = (int)ExtractJsonDouble(respText, "count");
   if(count <= 0) count = 500;
   if(count > 5000) count = 5000;

   if(sym == "" || !SymbolSelect(sym, true))
   {
      string failBody = StringFormat(
         "{\\"cmdId\\":\\"%s\\",\\"ok\\":false,\\"message\\":\\"Simbol tidak ditemukan di MarketWatch MT5: %s\\",\\"bars\\":[]}",
         EscapeJsonString(cmdId), EscapeJsonString(sym)
      );
      string dummy = "";
      HttpPostJson("/mt5-rates", failBody, dummy, 2000);
      return;
   }

   ENUM_TIMEFRAMES period = MapTimeframeString(tfStr);
   MqlRates rates[];
   ArraySetAsSeries(rates, false);
   int copied = CopyRates(sym, period, 0, count, rates);
   if(copied <= 0)
   {
      int err = GetLastError();
      string failBody = StringFormat(
         "{\\"cmdId\\":\\"%s\\",\\"ok\\":false,\\"message\\":\\"CopyRates kosong/gagal (err=%d) untuk %s %s\\",\\"bars\\":[]}",
         EscapeJsonString(cmdId), err, EscapeJsonString(sym), EscapeJsonString(tfStr)
      );
      string dummy = "";
      HttpPostJson("/mt5-rates", failBody, dummy, 2000);
      return;
   }

   string barsJson = "[";
   for(int i = 0; i < copied; i++)
   {
      if(i > 0) barsJson += ",";
      long tsMs = (long)rates[i].time * 1000;
      barsJson += StringFormat(
         "{\\"time\\":%I64d,\\"open\\":%.6f,\\"high\\":%.6f,\\"low\\":%.6f,\\"close\\":%.6f,\\"volume\\":%I64d}",
         tsMs, rates[i].open, rates[i].high, rates[i].low, rates[i].close, rates[i].tick_volume
      );
   }
   barsJson += "]";
   string payload = StringFormat(
      "{\\"cmdId\\":\\"%s\\",\\"ok\\":true,\\"symbol\\":\\"%s\\",\\"timeframe\\":\\"%s\\",\\"bars\\":%s}",
      EscapeJsonString(cmdId), EscapeJsonString(sym), EscapeJsonString(tfStr), barsJson
   );
   string dummy = "";
   HttpPostJson("/mt5-rates", payload, dummy, 4000);
}

void ExecuteManualOrderFromJson(const string respText)
{
   string cmdId     = ExtractJsonString(respText, "cmdId");
   if(cmdId == "") cmdId = ExtractJsonString(respText, "queueId");
   string sym       = ExtractJsonString(respText, "symbol");
   string side      = ExtractJsonString(respText, "side");
   string orderType = ExtractJsonString(respText, "orderType");
   double volume    = ExtractJsonDouble(respText, "volume");
   double price     = ExtractJsonDouble(respText, "price");
   double sl        = ExtractJsonDouble(respText, "sl");
   double tp        = ExtractJsonDouble(respText, "tp");

   if(sym == "" || volume <= 0.0)
   {
      SendAckToTrawangan(cmdId, false, 0, 10013, "Payload ORDER tidak valid (symbol/volume kosong)");
      return;
   }
   if(!SymbolSelect(sym, true))
   {
      SendAckToTrawangan(cmdId, false, 0, 10013, "Simbol tidak ditemukan di MarketWatch: " + sym);
      return;
   }

   bool ok = false;
   if(orderType == "MARKET")
   {
      if(side == "BUY")
         ok = ExtTrade.Buy(volume, sym, 0.0, sl, tp, "trawangan manual");
      else
         ok = ExtTrade.Sell(volume, sym, 0.0, sl, tp, "trawangan manual");
   }
   else if(orderType == "LIMIT")
   {
      if(side == "BUY")
         ok = ExtTrade.BuyLimit(volume, price, sym, sl, tp, ORDER_TIME_GTC, 0, "trawangan manual");
      else
         ok = ExtTrade.SellLimit(volume, price, sym, sl, tp, ORDER_TIME_GTC, 0, "trawangan manual");
   }
   else if(orderType == "STOP")
   {
      if(side == "BUY")
         ok = ExtTrade.BuyStop(volume, price, sym, sl, tp, ORDER_TIME_GTC, 0, "trawangan manual");
      else
         ok = ExtTrade.SellStop(volume, price, sym, sl, tp, ORDER_TIME_GTC, 0, "trawangan manual");
   }
   else
   {
      SendAckToTrawangan(cmdId, false, 0, 10013, "Tipe order tidak dikenal: " + orderType);
      return;
   }

   ulong ticket = ExtTrade.ResultOrder();
   if(ticket == 0) ticket = ExtTrade.ResultDeal();
   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void ExecuteCancelCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   string ticketStr = ExtractJsonString(respText, "ticket");
   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(ticket == 0)
   {
      SendAckToTrawangan(cmdId, false, 0, 10013, "Ticket CANCEL tidak valid");
      return;
   }

   bool ok = false;
   if(OrderSelect(ticket))
      ok = ExtTrade.OrderDelete(ticket);
   else if(PositionSelectByTicket(ticket))
      ok = ExtTrade.PositionClose(ticket);
   else
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Ticket tidak ditemukan di terminal MT5");
      return;
   }
   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void ExecuteCloseCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   string ticketStr = ExtractJsonString(respText, "ticket");
   double reqVol = ExtractJsonDouble(respText, "volume");
   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(ticket == 0 || !PositionSelectByTicket(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Posisi tidak ditemukan untuk ticket #" + ticketStr);
      return;
   }

   double curVol = PositionGetDouble(POSITION_VOLUME);
   bool ok = false;
   if(reqVol > 0.0 && reqVol < curVol)
      ok = ExtTrade.PositionClosePartial(ticket, reqVol);
   else
      ok = ExtTrade.PositionClose(ticket);

   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void ExecuteModifyCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   string ticketStr = ExtractJsonString(respText, "ticket");
   double sl = ExtractJsonDouble(respText, "sl");
   double tp = ExtractJsonDouble(respText, "tp");
   ulong ticket = (ulong)StringToInteger(ticketStr);
   if(ticket == 0 || !PositionSelectByTicket(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Posisi tidak ditemukan untuk modify #" + ticketStr);
      return;
   }

   bool ok = ExtTrade.PositionModify(ticket, sl, tp);
   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void OnTimer()
{
   if(ExtLastSymbolSyncAt == 0 || (TimeCurrent() - ExtLastSymbolSyncAt) >= InpSymbolSyncSec)
      SyncMarketWatchSymbols();

   string payload = BuildAccountSnapshotJson();
   string respText = "";
   int res = HttpPostJson("/mt5-sync", payload, respText, 500);
   if(res == 200 && StringLen(respText) > 2)
   {
      UpdateWatchSymbolsFromJson(respText);
      if(StringFind(respText, "\\"action\\":\\"ORDER\\"") >= 0)
         ExecuteManualOrderFromJson(respText);
      else if(StringFind(respText, "\\"action\\":\\"CANCEL\\"") >= 0)
         ExecuteCancelCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"CLOSE\\"") >= 0)
         ExecuteCloseCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"MODIFY\\"") >= 0)
         ExecuteModifyCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"RATES\\"") >= 0)
         ExecuteCopyRatesCommand(respText);
   }

   SendWatchedTicks();
}
//+------------------------------------------------------------------+
`;
}
