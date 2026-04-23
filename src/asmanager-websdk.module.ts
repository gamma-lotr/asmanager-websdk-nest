import { HttpModule } from '@nestjs/axios';
import { DynamicModule, Module, Provider } from '@nestjs/common';
import { AsManagerWebSdkService } from './asmanager-websdk/asmanager-websdk.service';
import { ASMANAGER_WEBSDK_OPTIONS } from './asmanager-websdk.constants';
import {
  AsManagerWebSdkModuleAsyncOptions,
  AsManagerWebSdkModuleOptions,
} from './asmanager-websdk.interfaces';

@Module({})
export class AsManagerWebSdkModule {
  static forRoot(options: AsManagerWebSdkModuleOptions): DynamicModule {
    return {
      module: AsManagerWebSdkModule,
      imports: [HttpModule],
      providers: [
        {
          provide: ASMANAGER_WEBSDK_OPTIONS,
          useValue: options,
        },
        AsManagerWebSdkService,
      ],
      exports: [AsManagerWebSdkService],
    };
  }

  static forRootAsync(options: AsManagerWebSdkModuleAsyncOptions): DynamicModule {
    const optionsProvider: Provider = {
      provide: ASMANAGER_WEBSDK_OPTIONS,
      useFactory: options.useFactory,
      inject: options.inject ?? [],
    };

    return {
      module: AsManagerWebSdkModule,
      imports: [HttpModule, ...(options.imports ?? [])],
      providers: [optionsProvider, AsManagerWebSdkService],
      exports: [AsManagerWebSdkService],
    };
  }
}
