# asmanager-websdk-nest

Reusable NestJS module for integrating with ASManager WebSDK.

## Install

```bash
npm install asmanager-websdk-nest
```

## Quick Start (`forRoot`)

```ts
import { Module } from '@nestjs/common';
import { AsManagerWebSdkModule } from 'asmanager-websdk-nest';

@Module({
  imports: [
    AsManagerWebSdkModule.forRoot({
      host: 'http://your-asmanager-host:82',
      autoLogin: true,
      username: 'admin',
      password: 'your-password',
      tokenTtlMs: 20 * 60 * 1000,
    }),
  ],
})
export class AppModule {}
```

## Async Config (`forRootAsync`)

```ts
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AsManagerWebSdkModule } from 'asmanager-websdk-nest';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    AsManagerWebSdkModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        host: config.getOrThrow<string>('ASMANAGER_HOST'),
        autoLogin: config.get<boolean>('ASMANAGER_AUTO_LOGIN') ?? false,
        username: config.get<string>('ASMANAGER_USERNAME'),
        password: config.get<string>('ASMANAGER_PASSWORD'),
      }),
    }),
  ],
})
export class AppModule {}
```

## Inject and Use the Service

```ts
import { Injectable } from '@nestjs/common';
import { AsManagerWebSdkService } from 'asmanager-websdk-nest';

@Injectable()
export class AccessLogService {
  constructor(private readonly sdk: AsManagerWebSdkService) {}

  async getLatestLogs() {
    return this.sdk.getLogs({ waitTimeSeconds: 10, max_log: 50 });
  }
}
```

## Exported API

- `AsManagerWebSdkModule`
- `AsManagerWebSdkService`
- `AsManagerWebSdkModuleOptions`
- `AsManagerWebSdkModuleAsyncOptions`

## Local Development

```bash
npm install
npm run build
```

## License

MIT
