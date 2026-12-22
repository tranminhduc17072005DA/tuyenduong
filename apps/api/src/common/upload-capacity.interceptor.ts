import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { defer, finalize, Observable } from 'rxjs';
import { appError } from './errors';
import { UploadCapacityService } from './upload-capacity.service';

interface UploadedFileRequest extends Request {
  file?: { buffer?: Buffer };
}

@Injectable()
export class UploadCapacityInterceptor implements NestInterceptor {
  constructor(private readonly capacity: UploadCapacityService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const response = context.switchToHttp().getResponse<Response>();
    const release = this.capacity.tryAcquire();
    if (!release) {
      response.setHeader('Retry-After', '1');
      throw appError(503, 'UPLOAD_CAPACITY_EXCEEDED', 'Hệ thống đang xử lý đủ số lượt tải tệp, vui lòng thử lại sau.');
    }

    const request = context.switchToHttp().getRequest<UploadedFileRequest>();
    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      const buffer = request.file?.buffer;
      if (Buffer.isBuffer(buffer)) {
        buffer.fill(0);
        request.file!.buffer = Buffer.alloc(0);
      }
      release();
    };

    return defer(() => next.handle()).pipe(finalize(cleanup));
  }
}
