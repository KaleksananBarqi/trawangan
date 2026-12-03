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
#property version   "2.10"
#property description "Localhost Execution + MarketWatch + Live OHLCV/Tick + Native Protection Bridge for trawangan (Zero Cloud Relay)."

#include <Trade\\Trade.mqh>

input string InpBridgeUrl       = "http://127.0.0.1:${safePort}"; // Local Bridge Endpoint
input string InpSecretToken     = "${safeToken}";                 // Local Security Token (Match with trawangan Settings)
input int    InpPollMs          = 250;                            // Command & Tick Poll Interval (ms)
input int    InpSymbolSyncSec   = 20;                             // MarketWatch Symbol Sync Interval (sec)
input ulong  InpMagicNumber     = 20261124;                       // Magic Number for trawangan Manual Orders

struct ProtectionRule
{
   ulong  ticket;
   string symbol;
   bool   bepEnabled;
   double bepTriggerR;
   double bepTriggerPrice;
   double bepOffsetPts;
   double initialRiskPrice;
   bool   bepDone;
   bool   trailEnabled;
   double trailDistPts;
   double trailStepPts;
   double trailActPts;
   bool   partialEnabled;
   double partialPrice;
   double partialPct;
   bool   bepAfterPartial;
   bool   partialDone;
};

CTrade ExtTrade;
datetime ExtLastSymbolSyncAt = 0;
ulong    ExtInitTickMs = 0;
string   ExtWatchSymbols[];
ProtectionRule ExtProtections[];
string   ExtProtectionFile = "trawangan_protections.csv";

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
   if(res != 200)
   {
      int err = GetLastError();
      static datetime lastErrLog = 0;
      if(TimeLocal() - lastErrLog >= 5)
      {
         lastErrLog = TimeLocal();
         Print("[trawangan MT5 Bridge] WebRequest gagal path=", path, " http=", res, " err=", err);
      }
   }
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
      double contractSize = SymbolInfoDouble(sym, SYMBOL_TRADE_CONTRACT_SIZE);
      double tickValue = SymbolInfoDouble(sym, SYMBOL_TRADE_TICK_VALUE);
      double volMin = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
      double volStep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
      double volMax = SymbolInfoDouble(sym, SYMBOL_VOLUME_MAX);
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
         "{\\"symbol\\":\\"%s\\",\\"description\\":\\"%s\\",\\"digits\\":%I64d,\\"point\\":%.8f,\\"tickSize\\":%.8f,\\"bid\\":%.6f,\\"ask\\":%.6f,\\"spread\\":%I64d,\\"contractSize\\":%.4f,\\"tickValue\\":%.6f,\\"volumeMin\\":%.4f,\\"volumeStep\\":%.4f,\\"volumeMax\\":%.2f}",
         EscapeJsonString(sym), EscapeJsonString(desc), digits, point, tickSize, bid, ask, spread, contractSize, tickValue, volMin, volStep, volMax
      );
   }
   arr += "]";
   string payload = "{\\"symbols\\":" + arr + "}";
   string resp = "";
   int code = HttpPostJson("/mt5-symbols", payload, resp, 2000);
   if(code == 200)
      ExtLastSymbolSyncAt = TimeCurrent();
}

int FindProtectionIndex(const ulong ticket)
{
   int sz = ArraySize(ExtProtections);
   for(int i = 0; i < sz; i++)
   {
      if(ExtProtections[i].ticket == ticket)
         return i;
   }
   return -1;
}

void RemoveProtectionAt(const int idx)
{
   int sz = ArraySize(ExtProtections);
   if(idx < 0 || idx >= sz) return;
   for(int j = idx; j < sz - 1; j++)
      ExtProtections[j] = ExtProtections[j + 1];
   ArrayResize(ExtProtections, sz - 1);
}

void SaveProtectionsToDisk()
{
   int fh = FileOpen(ExtProtectionFile, FILE_WRITE|FILE_TXT|FILE_ANSI);
   if(fh == INVALID_HANDLE) return;
   int sz = ArraySize(ExtProtections);
   for(int i = 0; i < sz; i++)
   {
      ProtectionRule r = ExtProtections[i];
      string line = StringFormat(
         "%I64u;%s;%d;%.4f;%.6f;%.2f;%.6f;%d;%d;%.2f;%.2f;%.2f;%d;%.6f;%.2f;%d;%d\\n",
         r.ticket,
         r.symbol,
         r.bepEnabled ? 1 : 0,
         r.bepTriggerR,
         r.bepTriggerPrice,
         r.bepOffsetPts,
         r.initialRiskPrice,
         r.bepDone ? 1 : 0,
         r.trailEnabled ? 1 : 0,
         r.trailDistPts,
         r.trailStepPts,
         r.trailActPts,
         r.partialEnabled ? 1 : 0,
         r.partialPrice,
         r.partialPct,
         r.bepAfterPartial ? 1 : 0,
         r.partialDone ? 1 : 0
      );
      FileWriteString(fh, line);
   }
   FileClose(fh);
}

void LoadProtectionsFromDisk()
{
   ArrayResize(ExtProtections, 0);
   if(!FileIsExist(ExtProtectionFile)) return;
   int fh = FileOpen(ExtProtectionFile, FILE_READ|FILE_TXT|FILE_ANSI);
   if(fh == INVALID_HANDLE) return;
   while(!FileIsEnding(fh))
   {
      string line = FileReadString(fh);
      StringTrimLeft(line);
      StringTrimRight(line);
      if(line == "") continue;
      string cols[];
      int n = StringSplit(line, ';', cols);
      if(n < 17) continue;
      ulong ticket = (ulong)StringToInteger(cols[0]);
      if(ticket == 0) continue;
      ProtectionRule r;
      r.ticket           = ticket;
      r.symbol           = cols[1];
      r.bepEnabled       = (StringToInteger(cols[2]) != 0);
      r.bepTriggerR      = StringToDouble(cols[3]);
      r.bepTriggerPrice  = StringToDouble(cols[4]);
      r.bepOffsetPts     = StringToDouble(cols[5]);
      r.initialRiskPrice = StringToDouble(cols[6]);
      r.bepDone          = (StringToInteger(cols[7]) != 0);
      r.trailEnabled     = (StringToInteger(cols[8]) != 0);
      r.trailDistPts     = StringToDouble(cols[9]);
      r.trailStepPts     = StringToDouble(cols[10]);
      r.trailActPts      = StringToDouble(cols[11]);
      r.partialEnabled   = (StringToInteger(cols[12]) != 0);
      r.partialPrice     = StringToDouble(cols[13]);
      r.partialPct       = StringToDouble(cols[14]);
      r.bepAfterPartial  = (StringToInteger(cols[15]) != 0);
      r.partialDone      = (StringToInteger(cols[16]) != 0);
      int sz = ArraySize(ExtProtections);
      ArrayResize(ExtProtections, sz + 1);
      ExtProtections[sz] = r;
   }
   FileClose(fh);
}

void EvaluateProtections()
{
   if(!TerminalInfoInteger(TERMINAL_TRADE_ALLOWED) || !MQLInfoInteger(MQL_TRADE_ALLOWED))
      return;

   bool dirty = false;
   bool connected = (TerminalInfoInteger(TERMINAL_CONNECTED) != 0);

   for(int i = ArraySize(ExtProtections) - 1; i >= 0; i--)
   {
      ulong ticket = ExtProtections[i].ticket;
      if(!PositionSelectByTicket(ticket))
      {
         if(connected && (GetTickCount64() - ExtInitTickMs) > 5000)
         {
            RemoveProtectionAt(i);
            dirty = true;
         }
         continue;
      }

      string sym   = PositionGetString(POSITION_SYMBOL);
      long   ptype = PositionGetInteger(POSITION_TYPE);
      double openPx = PositionGetDouble(POSITION_PRICE_OPEN);
      double curSl  = PositionGetDouble(POSITION_SL);
      double curTp  = PositionGetDouble(POSITION_TP);
      double vol    = PositionGetDouble(POSITION_VOLUME);

      MqlTick tk;
      if(!SymbolInfoTick(sym, tk)) continue;
      double curPx = (ptype == POSITION_TYPE_BUY) ? tk.bid : tk.ask;
      double point = SymbolInfoDouble(sym, SYMBOL_POINT);
      if(point <= 0.0) continue;
      int digits = (int)SymbolInfoInteger(sym, SYMBOL_DIGITS);
      double minStopDist = (double)SymbolInfoInteger(sym, SYMBOL_TRADE_STOPS_LEVEL) * point;

      // 1. Auto Partial TP (1 level)
      if(ExtProtections[i].partialEnabled && !ExtProtections[i].partialDone &&
         ExtProtections[i].partialPrice > 0.0 && ExtProtections[i].partialPct > 0.0)
      {
         bool hitPartial = (ptype == POSITION_TYPE_BUY && curPx >= ExtProtections[i].partialPrice) ||
                           (ptype == POSITION_TYPE_SELL && curPx <= ExtProtections[i].partialPrice);
         if(hitPartial)
         {
            double vMin  = SymbolInfoDouble(sym, SYMBOL_VOLUME_MIN);
            double vStep = SymbolInfoDouble(sym, SYMBOL_VOLUME_STEP);
            if(vStep <= 0.0) vStep = 0.01;
            double closeVol = MathFloor((vol * (ExtProtections[i].partialPct / 100.0)) / vStep) * vStep;
            closeVol = NormalizeDouble(closeVol, 4);
            if(closeVol >= vMin && closeVol < vol)
            {
               ExtTrade.SetTypeFillingBySymbol(sym);
               if(ExtTrade.PositionClosePartial(ticket, closeVol))
               {
                  ExtProtections[i].partialDone = true;
                  if(ExtProtections[i].bepAfterPartial)
                     ExtProtections[i].bepEnabled = true;
                  dirty = true;
                  Print("[trawangan MT5 Bridge] Auto Partial TP #", ticket, " closed=", closeVol);
               }
            }
            else
            {
               ExtProtections[i].partialDone = true;
               dirty = true;
            }
         }
      }

      // 2. Auto-BEP
      if(ExtProtections[i].bepEnabled && !ExtProtections[i].bepDone)
      {
         double profitDist = (ptype == POSITION_TYPE_BUY) ? (curPx - openPx) : (openPx - curPx);
         bool hitBep = false;
         if(ExtProtections[i].bepAfterPartial && ExtProtections[i].partialDone)
            hitBep = true;
         else if(ExtProtections[i].bepTriggerPrice > 0.0)
            hitBep = (ptype == POSITION_TYPE_BUY && curPx >= ExtProtections[i].bepTriggerPrice) ||
                     (ptype == POSITION_TYPE_SELL && curPx <= ExtProtections[i].bepTriggerPrice);
         else if(ExtProtections[i].bepTriggerR > 0.0 && ExtProtections[i].initialRiskPrice > 0.0)
            hitBep = (profitDist >= ExtProtections[i].initialRiskPrice * ExtProtections[i].bepTriggerR);

         if(hitBep)
         {
            double bepSl = (ptype == POSITION_TYPE_BUY)
               ? NormalizeDouble(openPx + ExtProtections[i].bepOffsetPts * point, digits)
               : NormalizeDouble(openPx - ExtProtections[i].bepOffsetPts * point, digits);
            bool improves = (ptype == POSITION_TYPE_BUY)
               ? (curSl == 0.0 || bepSl > curSl + point * 0.5)
               : (curSl == 0.0 || bepSl < curSl - point * 0.5);
            bool validStop = (ptype == POSITION_TYPE_BUY)
               ? ((curPx - bepSl) >= minStopDist)
               : ((bepSl - curPx) >= minStopDist);
            if(improves && validStop)
            {
               if(ExtTrade.PositionModify(ticket, bepSl, curTp))
               {
                  curSl = bepSl;
                  ExtProtections[i].bepDone = true;
                  dirty = true;
                  Print("[trawangan MT5 Bridge] Auto-BEP #", ticket, " SL=", bepSl);
               }
            }
         }
      }

      // 3. Trailing Stop
      if(ExtProtections[i].trailEnabled && ExtProtections[i].trailDistPts > 0.0)
      {
         double trailDist = ExtProtections[i].trailDistPts * point;
         double stepDist  = MathMax(1.0, ExtProtections[i].trailStepPts) * point;
         double actDist   = ExtProtections[i].trailActPts * point;
         double profitDist = (ptype == POSITION_TYPE_BUY) ? (curPx - openPx) : (openPx - curPx);
         bool activated = (actDist > 0.0) ? (profitDist >= actDist) : (profitDist >= trailDist);
         if(activated)
         {
            double desiredSl = (ptype == POSITION_TYPE_BUY)
               ? NormalizeDouble(curPx - trailDist, digits)
               : NormalizeDouble(curPx + trailDist, digits);
            bool improves = (ptype == POSITION_TYPE_BUY)
               ? (curSl == 0.0 ? desiredSl >= openPx : desiredSl >= curSl + stepDist)
               : (curSl == 0.0 ? desiredSl <= openPx : desiredSl <= curSl - stepDist);
            bool validStop = (ptype == POSITION_TYPE_BUY)
               ? ((curPx - desiredSl) >= minStopDist)
               : ((desiredSl - curPx) >= minStopDist);
            if(improves && validStop)
            {
               if(ExtTrade.PositionModify(ticket, desiredSl, curTp))
                  Print("[trawangan MT5 Bridge] Trailing SL #", ticket, " SL=", desiredSl);
            }
         }
      }
   }

   if(dirty)
      SaveProtectionsToDisk();
}

int OnInit()
{
   ExtInitTickMs = GetTickCount64();
   ExtTrade.SetExpertMagicNumber(InpMagicNumber);
   LoadProtectionsFromDisk();
   EventSetMillisecondTimer(InpPollMs);
   SyncMarketWatchSymbols();
   Print("[trawangan MT5 Bridge] v2.10 Active & ready. URL=", InpBridgeUrl, " Protections=", ArraySize(ExtProtections));
   return(INIT_SUCCEEDED);
}

void OnTick()
{
   EvaluateProtections();
}

void OnDeinit(const int reason)
{
   EventKillTimer();
   SaveProtectionsToDisk();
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

   string protJson = "[";
   int totalProt = ArraySize(ExtProtections);
   for(int i = 0; i < totalProt; i++)
   {
      if(i > 0) protJson += ",";
      ProtectionRule r = ExtProtections[i];
      protJson += StringFormat(
         "{\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"bepEnabled\\":%s,\\"bepTriggerR\\":%.4f,\\"bepTriggerPrice\\":%.6f,\\"bepOffsetPts\\":%.2f,\\"initialRiskPrice\\":%.6f,\\"bepDone\\":%s,\\"trailEnabled\\":%s,\\"trailDistPts\\":%.2f,\\"trailStepPts\\":%.2f,\\"trailActPts\\":%.2f,\\"partialEnabled\\":%s,\\"partialPrice\\":%.6f,\\"partialPct\\":%.2f,\\"bepAfterPartial\\":%s,\\"partialDone\\":%s}",
         r.ticket,
         EscapeJsonString(r.symbol),
         r.bepEnabled ? "true" : "false",
         r.bepTriggerR,
         r.bepTriggerPrice,
         r.bepOffsetPts,
         r.initialRiskPrice,
         r.bepDone ? "true" : "false",
         r.trailEnabled ? "true" : "false",
         r.trailDistPts,
         r.trailStepPts,
         r.trailActPts,
         r.partialEnabled ? "true" : "false",
         r.partialPrice,
         r.partialPct,
         r.bepAfterPartial ? "true" : "false",
         r.partialDone ? "true" : "false"
      );
   }
   protJson += "]";

   return StringFormat(
      "{\\"currency\\":\\"%s\\",\\"server\\":\\"%s\\",\\"balance\\":%.2f,\\"equity\\":%.2f,\\"freeMargin\\":%.2f,\\"positions\\":%s,\\"orders\\":%s,\\"protections\\":%s}",
      EscapeJsonString(currency), EscapeJsonString(server), balance, equity, freeMgn, posJson, ordJson, protJson
   );
}

string ExtractJsonString(const string json, const string key)
{
   string pattern = "\\"" + key + "\\":\\"";
   int start = StringFind(json, pattern);
   if(start < 0) return "";
   start += StringLen(pattern);
   int end = StringFind(json, "\\"", start);
   if(end < 0) return "";
   return StringSubstr(json, start, end - start);
}

double ExtractJsonDouble(const string json, const string key)
{
   string pattern = "\\"" + key + "\\":";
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

ulong ExtractJsonUlong(const string json, const string key)
{
   string strVal = ExtractJsonString(json, key);
   if(strVal != "")
      return (ulong)StringToInteger(strVal);

   string pattern = "\\"" + key + "\\":";
   int start = StringFind(json, pattern);
   if(start < 0) return 0;
   start += StringLen(pattern);
   int endComma = StringFind(json, ",", start);
   int endBrace = StringFind(json, "}", start);
   int end = endComma;
   if(end < 0 || (endBrace >= 0 && endBrace < end)) end = endBrace;
   if(end < 0) end = StringLen(json);
   string raw = StringSubstr(json, start, end - start);
   StringReplace(raw, "\\"", "");
   StringTrimLeft(raw);
   StringTrimRight(raw);
   return (ulong)StringToInteger(raw);
}

bool ExtractJsonBool(const string json, const string key)
{
   string pattern = "\\"" + key + "\\":";
   int start = StringFind(json, pattern);
   if(start < 0) return false;
   start += StringLen(pattern);
   int endComma = StringFind(json, ",", start);
   int endBrace = StringFind(json, "}", start);
   int end = endComma;
   if(end < 0 || (endBrace >= 0 && endBrace < end)) end = endBrace;
   if(end < 0) end = StringLen(json);
   string raw = StringSubstr(json, start, end - start);
   StringTrimLeft(raw);
   StringTrimRight(raw);
   return (StringFind(raw, "true") == 0);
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

   ExtTrade.SetTypeFillingBySymbol(sym);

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
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   if(ticket == 0)
   {
      SendAckToTrawangan(cmdId, false, 0, 10013, "Ticket CANCEL tidak valid");
      return;
   }

   bool ok = false;
   if(OrderSelect(ticket))
      ok = ExtTrade.OrderDelete(ticket);
   else if(PositionSelectByTicket(ticket))
   {
      ExtTrade.SetTypeFillingBySymbol(PositionGetString(POSITION_SYMBOL));
      ok = ExtTrade.PositionClose(ticket);
   }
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
   double reqVol = ExtractJsonDouble(respText, "volume");
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   if(ticket == 0 || !PositionSelectByTicket(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Posisi tidak ditemukan untuk ticket #" + IntegerToString((long)ticket));
      return;
   }

   ExtTrade.SetTypeFillingBySymbol(PositionGetString(POSITION_SYMBOL));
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
   double sl = ExtractJsonDouble(respText, "sl");
   double tp = ExtractJsonDouble(respText, "tp");
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   if(ticket == 0 || !PositionSelectByTicket(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Posisi tidak ditemukan untuk modify #" + IntegerToString((long)ticket));
      return;
   }

   bool ok = ExtTrade.PositionModify(ticket, sl, tp);
   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void ExecuteModifyOrderCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   double price = ExtractJsonDouble(respText, "price");
   double sl    = ExtractJsonDouble(respText, "sl");
   double tp    = ExtractJsonDouble(respText, "tp");
   if(ticket == 0 || !OrderSelect(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Pending order tidak ditemukan #" + IntegerToString((long)ticket));
      return;
   }
   if(price <= 0.0) price = OrderGetDouble(ORDER_PRICE_OPEN);
   ENUM_ORDER_TYPE_TIME timeType = (ENUM_ORDER_TYPE_TIME)OrderGetInteger(ORDER_TYPE_TIME);
   datetime exp = (datetime)OrderGetInteger(ORDER_TIME_EXPIRATION);
   bool ok = ExtTrade.OrderModify(ticket, price, sl, tp, timeType, exp);
   SendAckToTrawangan(cmdId, ok, ticket, ExtTrade.ResultRetcode(), ExtTrade.ResultRetcodeDescription());
}

void ExecuteSetProtectionCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   if(ticket == 0 || !PositionSelectByTicket(ticket))
   {
      SendAckToTrawangan(cmdId, false, ticket, 10013, "Posisi tidak ditemukan untuk proteksi #" + IntegerToString((long)ticket));
      return;
   }

   ProtectionRule r;
   r.ticket           = ticket;
   r.symbol           = PositionGetString(POSITION_SYMBOL);
   r.bepEnabled       = ExtractJsonBool(respText, "bepEnabled");
   r.bepTriggerR      = ExtractJsonDouble(respText, "bepTriggerR");
   r.bepTriggerPrice  = ExtractJsonDouble(respText, "bepTriggerPrice");
   r.bepOffsetPts     = ExtractJsonDouble(respText, "bepOffsetPts");
   r.bepDone          = false;
   double openPx      = PositionGetDouble(POSITION_PRICE_OPEN);
   double curSl       = PositionGetDouble(POSITION_SL);
   double initRisk    = ExtractJsonDouble(respText, "initialRiskPrice");
   if(initRisk <= 0.0 && curSl > 0.0)
      initRisk = MathAbs(openPx - curSl);
   r.initialRiskPrice = initRisk;

   r.trailEnabled     = ExtractJsonBool(respText, "trailEnabled");
   r.trailDistPts     = ExtractJsonDouble(respText, "trailDistPts");
   r.trailStepPts     = ExtractJsonDouble(respText, "trailStepPts");
   r.trailActPts      = ExtractJsonDouble(respText, "trailActPts");

   r.partialEnabled   = ExtractJsonBool(respText, "partialEnabled");
   r.partialPrice     = ExtractJsonDouble(respText, "partialPrice");
   r.partialPct       = ExtractJsonDouble(respText, "partialPct");
   r.bepAfterPartial  = ExtractJsonBool(respText, "bepAfterPartial");
   r.partialDone      = false;

   int idx = FindProtectionIndex(ticket);
   if(idx >= 0)
      ExtProtections[idx] = r;
   else
   {
      int sz = ArraySize(ExtProtections);
      ArrayResize(ExtProtections, sz + 1);
      ExtProtections[sz] = r;
   }
   SaveProtectionsToDisk();
   SendAckToTrawangan(cmdId, true, ticket, 10009, "Proteksi EA MT5 aktif");
}

void ExecuteClearProtectionCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   ulong ticket = ExtractJsonUlong(respText, "ticket");
   int idx = FindProtectionIndex(ticket);
   if(idx >= 0)
   {
      RemoveProtectionAt(idx);
      SaveProtectionsToDisk();
   }
   SendAckToTrawangan(cmdId, true, ticket, 10009, "Proteksi EA MT5 dihapus");
}

void ExecuteHistoryCommand(const string respText)
{
   string cmdId = ExtractJsonString(respText, "cmdId");
   int days = (int)ExtractJsonDouble(respText, "days");
   if(days <= 0) days = 7;
   if(days > 90) days = 90;

   datetime toSec = TimeCurrent();
   datetime fromSec = toSec - (datetime)(days * 86400);
   if(!HistorySelect(fromSec, toSec))
   {
      string emptyBody = StringFormat("{\\"cmdId\\":\\"%s\\",\\"ok\\":true,\\"trades\\":[]}", EscapeJsonString(cmdId));
      string dummy = "";
      HttpPostJson("/mt5-history", emptyBody, dummy, 2500);
      return;
   }

   int total = HistoryDealsTotal();
   ulong outDeals[];
   for(int i = total - 1; i >= 0 && ArraySize(outDeals) < 120; i--)
   {
      ulong dt = HistoryDealGetTicket(i);
      if(dt == 0) continue;
      long entry = HistoryDealGetInteger(dt, DEAL_ENTRY);
      if(entry != DEAL_ENTRY_OUT && entry != DEAL_ENTRY_OUT_BY && entry != DEAL_ENTRY_INOUT)
         continue;
      int sz = ArraySize(outDeals);
      ArrayResize(outDeals, sz + 1);
      outDeals[sz] = dt;
   }

   string arr = "[";
   bool first = true;
   for(int k = 0; k < ArraySize(outDeals); k++)
   {
      ulong dt = outDeals[k];
      HistorySelect(fromSec, toSec);
      string sym     = HistoryDealGetString(dt, DEAL_SYMBOL);
      long   dtype   = HistoryDealGetInteger(dt, DEAL_TYPE);
      string side    = (dtype == DEAL_TYPE_SELL) ? "LONG" : "SHORT";
      double vol     = HistoryDealGetDouble(dt, DEAL_VOLUME);
      double exitPx  = HistoryDealGetDouble(dt, DEAL_PRICE);
      double profit  = HistoryDealGetDouble(dt, DEAL_PROFIT) + HistoryDealGetDouble(dt, DEAL_COMMISSION) + HistoryDealGetDouble(dt, DEAL_SWAP);
      long   timeMs  = HistoryDealGetInteger(dt, DEAL_TIME_MSC);
      if(timeMs <= 0) timeMs = HistoryDealGetInteger(dt, DEAL_TIME) * 1000;
      long   posId   = HistoryDealGetInteger(dt, DEAL_POSITION_ID);
      double entryPx = 0.0;
      if(posId > 0 && HistorySelectByPosition(posId))
      {
         int pdTotal = HistoryDealsTotal();
         for(int m = 0; m < pdTotal; m++)
         {
            ulong pdt = HistoryDealGetTicket(m);
            if(HistoryDealGetInteger(pdt, DEAL_ENTRY) == DEAL_ENTRY_IN)
            {
               entryPx = HistoryDealGetDouble(pdt, DEAL_PRICE);
               break;
            }
         }
      }

      if(!first) arr += ",";
      first = false;
      arr += StringFormat(
         "{\\"ticket\\":\\"%I64u\\",\\"symbol\\":\\"%s\\",\\"side\\":\\"%s\\",\\"volume\\":%.4f,\\"entryPrice\\":%.6f,\\"exitPrice\\":%.6f,\\"profit\\":%.2f,\\"timeMs\\":%I64d}",
         dt, EscapeJsonString(sym), side, vol, entryPx, exitPx, profit, timeMs
      );
   }
   arr += "]";
   string payload = StringFormat("{\\"cmdId\\":\\"%s\\",\\"ok\\":true,\\"trades\\":%s}", EscapeJsonString(cmdId), arr);
   string dummy = "";
   HttpPostJson("/mt5-history", payload, dummy, 4000);
}

void OnTimer()
{
   EvaluateProtections();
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
      else if(StringFind(respText, "\\"action\\":\\"MODIFY_ORDER\\"") >= 0)
         ExecuteModifyOrderCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"SET_PROTECTION\\"") >= 0)
         ExecuteSetProtectionCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"CLEAR_PROTECTION\\"") >= 0)
         ExecuteClearProtectionCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"HISTORY\\"") >= 0)
         ExecuteHistoryCommand(respText);
      else if(StringFind(respText, "\\"action\\":\\"RATES\\"") >= 0)
         ExecuteCopyRatesCommand(respText);
   }

   SendWatchedTicks();
}
//+------------------------------------------------------------------+
`;
}
