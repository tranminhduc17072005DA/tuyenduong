import { Inject, Injectable } from '@nestjs/common';
import { APP_ENV } from '../config/app-config.module';
import { AppEnv } from '../config/env';

@Injectable()
export class UploadCapacityService {
  private active = 0;

  constructor(@Inject(APP_ENV) private readonly env: Pick<AppEnv, 'uploadMaxConcurrent'>) {}

  get inFlight(): number {
    return this.active;
  }

  tryAcquire(): (() => void) | null {
    if (this.active >= this.env.uploadMaxConcurrent) return null;
    this.active++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.active--;
    };
  }
}
