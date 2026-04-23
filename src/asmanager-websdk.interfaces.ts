import type { ModuleMetadata } from '@nestjs/common';

export interface AsManagerWebSdkModuleOptions {
  host: string;
  autoLogin?: boolean;
  username?: string;
  password?: string;
  tokenTtlMs?: number;
}

export interface AsManagerWebSdkModuleAsyncOptions
  extends Pick<ModuleMetadata, 'imports'> {
  inject?: any[];
  useFactory: (
    ...args: any[]
  ) => Promise<AsManagerWebSdkModuleOptions> | AsManagerWebSdkModuleOptions;
}
