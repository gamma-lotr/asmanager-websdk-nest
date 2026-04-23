import { HttpService } from '@nestjs/axios';
import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';

import { firstValueFrom } from 'rxjs';
import * as qs from 'qs';
import { ASMANAGER_WEBSDK_OPTIONS } from '../asmanager-websdk.constants';
import type { AsManagerWebSdkModuleOptions } from '../asmanager-websdk.interfaces';

type AnyJson = Record<string, any>;

@Injectable() //can inject in controller
export class AsManagerWebSdkService implements OnModuleInit {
  private readonly logger = new Logger(AsManagerWebSdkService.name);
  private accessToken?: string;
  private tokenFetchedAtMs?: number;
  private webClientGuid?: string;

  // PDF says token expires if you don’t access the server for ~20 minutes.
  private readonly tokenTtlMs: number;
 //url setup
  private readonly webServiceUrl: string;
  private readonly lprLogUrl: string;
  private readonly controllerListUrl: string;
  // (Polling code removed)

  constructor(
    private readonly http: HttpService,
    @Inject(ASMANAGER_WEBSDK_OPTIONS)
    private readonly options: AsManagerWebSdkModuleOptions,
  ) {
    const host = this.options.host;
    this.tokenTtlMs = this.options.tokenTtlMs ?? 20 * 60 * 1000;
    this.webServiceUrl = `${host}/ASWeb/WebService.srf`; //main API
    this.lprLogUrl = `${host}/ASWeb/bin/LPRLog.srf`; //lpr log API
    this.controllerListUrl = `${host}/ASWeb/bin/ControllerList.srf`; //live GET_LOGS via controller list
  }

  async onModuleInit() {
    if (this.options.autoLogin) {
      const username = this.options.username;
      const password = this.options.password;
      if (!username || !password) {
        this.logger.warn(
          'ASMANAGER_AUTO_LOGIN=true but missing ASMANAGER_USERNAME/ASMANAGER_PASSWORD; skipping auto-login.',
        );
      } else {
        try {
          await this.login(username, password);
          this.logger.log('ASManager auto-login: SUCCESS');
        } catch (e: any) {
          this.logger.error(
            `ASManager auto-login: FAILED (${e?.message ?? e})`,
          );
        }
      }
    }

    // (No background polling)
  }

  private isTokenFresh() {
    return (
      !!this.accessToken &&
      !!this.tokenFetchedAtMs &&
      Date.now() - this.tokenFetchedAtMs < this.tokenTtlMs
    );
  }

  private async ensureToken() {
    if (this.isTokenFresh()) return;

    const username = this.options.username;
    const password = this.options.password;
    if (!username || !password) {
      throw new Error('Missing ASManager credentials for login.');
    }

    this.logger.warn('Token missing/expired; trying auto-login...');
    await this.login(username, password);
  }

  async login(username: string, password: string) {
    // The PDF shows LOGIN can be done via GET or POST. We use GET for simplicity.
    const res = await firstValueFrom(
      this.http.get<AnyJson>(this.webServiceUrl, {
        params: { action: 'LOGIN', username, password },
      }),
    );

    const data = res.data;
    if (!data?.success || !data?.token) {
      throw new Error(`ASManager LOGIN failed: ${JSON.stringify(data)}`);
    }

    this.accessToken = data.token;
    this.tokenFetchedAtMs = Date.now();
    this.webClientGuid = undefined; // will be fetched when needed

    return data as { success: number; token: string; version?: string };
  }

  async logout() {
    if (!this.accessToken) return;

    await firstValueFrom(
      this.http.get<AnyJson>(this.webServiceUrl, {
        params: { action: 'LOGOUT', token: this.accessToken },
      }),
    );

    this.accessToken = undefined;
    this.tokenFetchedAtMs = undefined;
    this.webClientGuid = undefined;
  }
  
 //monitor client guid
  private async ensureMonitorClientGuid() {
    await this.ensureToken();

    if (this.webClientGuid) return;

    const res = await firstValueFrom(
      this.http.get<AnyJson>(this.webServiceUrl, {
        params: {
          token: this.accessToken,
          module: 'monitor',
          action: 'WEBCLIENT_LOGIN',
          login: 1,
        },
      }),
    );

    const data = res.data;
    if (!data?.success || !data?.client_guid) {
      // PDF mentions errcode=3 timeout; for now just surface the response.
      throw new Error(
        `WEBCLIENT_LOGIN failed: ${JSON.stringify(data, null, 2)}`,
      );
    }

    this.webClientGuid = data.client_guid;
  }

  private async get<T = AnyJson>(params: Record<string, any>): Promise<T> {
    const res = await firstValueFrom(this.http.get<T>(this.webServiceUrl, { params }));
    return res.data;
  }

  private async postFormUrlEncoded<T = AnyJson>(
    params: Record<string, any>,
  ): Promise<T> {
    // Some WebSDK operations (like photo updates) require POST with
    // `application/x-www-form-urlencoded` according to the PDF.
    const body = qs.stringify(params);
    const res = await firstValueFrom(
      this.http.post<T>(this.webServiceUrl, body, {
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      }),
    );
    return res.data;
  }

  // ---------------- Live GET_LOGS via ControllerList.srf (SDK example) -------------

  async getLiveLogsViaControllerList(options?: {
    waitTimeSeconds?: number;
    maxLog?: number;
    lastLogId?: number; // l_logid
  }) {
    // Need client_guid, which requires a valid token + WEBCLIENT_LOGIN
    await this.ensureMonitorClientGuid();

    const payload: Record<string, any> = {
      token: this.accessToken,
      wait_time: options?.waitTimeSeconds ?? 10,
      client_guid: this.webClientGuid,
      module: 'monitor',
      action: 'GET_LOGS',
      l_logid: options?.lastLogId ?? -1,
      max_log: options?.maxLog ?? 50,
    };

    try {
      const res = await firstValueFrom(
        this.http.post<AnyJson>(this.controllerListUrl, qs.stringify(payload), {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        }),
      );

      return res.data;
    } catch (err: any) {
      // Surface useful diagnostics to help troubleshoot 500s
      const resp = err?.response;
      const msg = {
        message: err?.message ?? 'SDK request failed',
        url: this.controllerListUrl,
        payload,
        status: resp?.status ?? null,
        statusText: resp?.statusText ?? null,
        data: resp?.data ?? null,
      };
      this.logger.error(`ControllerList.srf error: ${JSON.stringify(msg)}`);
      throw err;
    }
  }

  // ---------------- Monitor ----------------

  async getAllDevices() {
    await this.ensureMonitorClientGuid();

    return this.get({
      token: this.accessToken,
      module: 'monitor',
      action: 'GET_ALL_DEVICES',
      client_guid: this.webClientGuid,
    });
  }

  async getUpdatedDeviceStatus(waitTimeSeconds = 30) {
    await this.ensureMonitorClientGuid();

    return this.get({
      token: this.accessToken,
      module: 'monitor',
      action: 'GET_UPDATED_DEVICE_STATUS',
      client_guid: this.webClientGuid,
      wait_time: waitTimeSeconds,
    });
  }

  async getLogs(options?: {
    waitTimeSeconds?: number;
    a_logid?: number;
    am_logid?: number;
    e_logid?: number;
    max_log?: number;
  }) {
    await this.ensureMonitorClientGuid();

    return this.get({
      token: this.accessToken,
      module: 'monitor',
      action: 'GET_LOGS',
      client_guid: this.webClientGuid,
      wait_time: options?.waitTimeSeconds ?? 30,
      a_logid: options?.a_logid ?? -1,
      am_logid: options?.am_logid ?? -1,
      e_logid: options?.e_logid ?? -1,
      max_log: options?.max_log ?? 50,
    });
  }

  // ---------------- Person Data (Card/Vehicle/User) ----------------

  async getCard(c_no: string, c_code: number) {
    if (!this.isTokenFresh()) throw new Error('Call login() first.');

    return this.get({
      token: this.accessToken,
      module: 'persondata',
      action: 'GET_CARD',
      c_no,
      c_code,
    });
  }

  async editCard(input: {
    c_no: string;
    c_code: number;
    action_type: 'edit' | 'add' | 'delete';
    pin_code?: number;
    c_type?: number;
    c_activation_enable?: number;
    c_activation?: string;
    c_deactivation_enable?: number;
    c_deactivation?: string;
    c_deactivation_time?: string;
    c_auto_inactive?: number;
    c_passcode?: number;
    c_privilege?: number;
    c_disable_lock_card?: number;
    c_def01?: string;
    c_def02?: string;
    c_def03?: string;
    c_def04?: string;
    c_def05?: string;
    c_def06?: string;
    ag_data?: Array<{ dvg_id: number; ag_id: number; action_type: number }>;
  }) {
    if (!this.isTokenFresh()) throw new Error('Call login() first.');

    const params: Record<string, any> = {
      token: this.accessToken,
      module: 'persondata',
      action: 'EDIT_CARD',
      c_no: input.c_no,
      c_code: input.c_code,
      action_type: input.action_type,
      pin_code: input.pin_code,
      c_type: input.c_type,
      c_activation_enable: input.c_activation_enable,
      c_activation: input.c_activation,
      c_deactivation_enable: input.c_deactivation_enable,
      c_deactivation: input.c_deactivation,
      c_deactivation_time: input.c_deactivation_time,
      c_auto_inactive: input.c_auto_inactive,
      c_passcode: input.c_passcode,
      c_privilege: input.c_privilege,
      c_disable_lock_card: input.c_disable_lock_card,
      c_def01: input.c_def01,
      c_def02: input.c_def02,
      c_def03: input.c_def03,
      c_def04: input.c_def04,
      c_def05: input.c_def05,
      c_def06: input.c_def06,
    };

    if (input.ag_data) {
      // PDF: ag_data is a JSON string, so we must JSON.stringify it.
      params.ag_data = JSON.stringify(input.ag_data);
    }

    // Remove undefined fields to avoid sending e.g. key=undefined.
    Object.keys(params).forEach((k) => params[k] === undefined && delete params[k]);

    // The PDF doesn't explicitly mandate POST for EDIT_CARD.
    // Start with GET; switch to POST form-urlencoded if your server requires it.
    return this.get(params);
  }

  async getLprLogsByPeriod(options?: {
    period?:
      | 'live'
      | 'today'
      | 'yesterday'
      | 'this_week'
      | 'last_week'
      | 'this_month'
      | 'last_month'
      | 'date_range'
      | 'date_range_time'
      | 'all';
    unregisteredOnly?: boolean;
    start?: number;
    limit?: number;
    // Used when period is date_range/date_range_time
    startDate?: string; // yyyy/MM/dd
    endDate?: string; // yyyy/MM/dd
    startTime?: string; // HH:mm
    endTime?: string; // HH:mm
  }) {
    await this.ensureToken();

    const period = options?.period ?? 'all';
    const periodMap = {
      live: 7,
      today: 0,
      yesterday: 1,
      this_week: 2,
      last_week: 3,
      this_month: 4,
      last_month: 5,
      date_range: 6,
      date_range_time: 7,
      all: 7, // use date_range_time with a default range (SDK max ~6 months)
    } as const;

    const isDateRange =
      period === 'date_range' || period === 'date_range_time' || period === 'all';

    const formatDate = (d: Date) => {
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      return `${yyyy}/${mm}/${dd}`;
    };

    // SDK doc: date range cannot be greater than 6 months.
    // For "all" we default to last 180 days.
    const defaultEnd = new Date();
    const defaultStart = new Date();
    defaultStart.setDate(defaultStart.getDate() - 180);

    const startDate =
      period === 'all' ? formatDate(defaultStart) : options?.startDate;
    const endDate = period === 'all' ? formatDate(defaultEnd) : options?.endDate;

    const startTime = options?.startTime ?? '00:00';
    const endTime = options?.endTime ?? '23:59';
    const logTimeStart =
      isDateRange && startDate ? `${startDate} ${startTime}`
        : undefined;
    const logTimeEnd =
      isDateRange && endDate ? `${endDate} ${endTime}` : undefined;

    const res = await firstValueFrom(
      this.http.get<AnyJson>(this.lprLogUrl, {
        params: {
          token: this.accessToken,
          action: 'LPRLog',
          log_time_type: periodMap[period], // 0..7 from SDK doc
          log_time_start: logTimeStart,
          log_time_end: logTimeEnd,
          sort_by: 'log_time',
          sort_dir: 'DESC',
          start: options?.start ?? 0,
          limit: options?.limit ?? -1, // -1 => no paging
        },
      }),
    );

    const data: AnyJson[] = Array.isArray(res.data?.data) ? res.data.data : [];
    // Default to "all logs" unless caller asks for unregistered-only.
    const unregisteredOnly = options?.unregisteredOnly ?? false;

    return data
      .filter((e) =>
        unregisteredOnly
          ? typeof e?.log_msg === 'string' &&
            e.log_msg.includes('Unregistered Vehicle')
          : true,
      )
      .map((e) => ({
        plateNo: e?.log_plateno_recog ?? null,
        lane: e?.log_lane ?? null,
        dateTime: e?.log_time ?? null,
        message: e?.log_msg ?? null,
        lprId: e?.log_lpr_id ?? null,
        laneId: e?.log_lane_id ?? null,
        logId: e?.log_id ?? null,
      }));
  }

  // ---------------- LPR Unregistered Vehicle Logs ----------------

  async getUnregisteredVehicleLogs(options?: {
    waitTimeSeconds?: number;
    // Cursor ids for access/alarm/event logs. (PDF doesn't expose separate
    // LPR cursor ids, so we just keep using these for the overall GET_LOGS call.)
    a_logid?: number;
    am_logid?: number;
    e_logid?: number;
    max_log?: number;
  }) {
    const logs = await this.getLogs({
      waitTimeSeconds: options?.waitTimeSeconds ?? 30,
      a_logid: options?.a_logid ?? -1,
      am_logid: options?.am_logid ?? -1,
      e_logid: options?.e_logid ?? -1,
      max_log: options?.max_log ?? 50,
    });

    const lprLog: AnyJson[] = Array.isArray(logs?.lpr_log) ? logs.lpr_log : [];

    return lprLog
      .filter(
        (e) =>
          typeof e?.log_msg === 'string' &&
          e.log_msg.includes('Unregistered Vehicle'),
      )
      .map((e) => this.parseUnregisteredVehicleLog(e));
  }

  private parseUnregisteredVehicleLog(entry: AnyJson) {
    // PDF sample:
    // log_lane: "[Device Group 1] LPR 1-W7 - Lane 1"
    // log_plateno_recog: "AGJ856B"
    // log_time: "2015/8/26 下午 04:31:48"
    const logLane = typeof entry?.log_lane === 'string' ? entry.log_lane : '';
    const bracketMatch = /^\[(.+?)\]\s*(.+)$/.exec(logLane);

    const deviceGroup = bracketMatch ? bracketMatch[1] : undefined;
    const rest = bracketMatch ? bracketMatch[2] : logLane;
    const lane = rest ? rest.split('-').pop()?.trim() : undefined;

    const logMsg = typeof entry?.log_msg === 'string' ? entry.log_msg : '';
    const invalidSchedule = logMsg.includes('Invalid Schedule');

    return {
      plateNo: entry?.log_plateno_recog ?? null,
      lane: lane ?? null,
      dateTime: entry?.log_time ?? null,
      server: deviceGroup ?? null, // "From which server"
      invalidSchedule,
      logId: entry?.log_id ?? null,
      raw: {
        log_msg: logMsg,
        log_dg_id: entry?.log_dg_id ?? null,
        log_lane: logLane,
        log_lpr_id: entry?.log_lpr_id ?? null,
      },
    };
  }

  // (All polling helpers removed)
}

