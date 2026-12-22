import { Global, Module } from '@nestjs/common';
import { RedisStateStore } from './redis-state.store';
import { UploadCapacityInterceptor } from './upload-capacity.interceptor';
import { UploadCapacityService } from './upload-capacity.service';

@Global()
@Module({
  providers: [RedisStateStore, UploadCapacityService, UploadCapacityInterceptor],
  exports: [RedisStateStore, UploadCapacityService, UploadCapacityInterceptor],
})
export class RedisStateModule {}
