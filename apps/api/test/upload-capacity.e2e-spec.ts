import { CallHandler, ExecutionContext } from '@nestjs/common';
import { HttpException } from '@nestjs/common';
import { UploadCapacityInterceptor } from '../src/common/upload-capacity.interceptor';
import { UploadCapacityService } from '../src/common/upload-capacity.service';
import { Observable, Subject, throwError } from 'rxjs';

function context(fileBuffer: Buffer) {
  const req = { file: { buffer: fileBuffer } };
  const res = { setHeader: jest.fn() };
  return {
    req,
    res,
    execution: {
      switchToHttp: () => ({
        getRequest: () => req,
        getResponse: () => res,
      }),
    } as unknown as ExecutionContext,
  };
}

function runRequest(interceptor: UploadCapacityInterceptor, ctx: ReturnType<typeof context>, source: Observable<unknown>) {
  const next: CallHandler = { handle: () => source };
  return interceptor.intercept(ctx.execution, next);
}

describe('concurrent upload admission', () => {
  it('caps concurrent requests, returns 503 with Retry-After, and releases/clears buffers on completion', async () => {
    const capacity = new UploadCapacityService({ uploadMaxConcurrent: 2 });
    const interceptor = new UploadCapacityInterceptor(capacity);
    const first = context(Buffer.from('first image'));
    const second = context(Buffer.from('second image'));
    const rejected = context(Buffer.from('rejected image'));

    const firstPending = new Subject<void>();
    const secondPending = new Subject<void>();
    const firstResult = runRequest(interceptor, first, firstPending);
    const secondResult = runRequest(interceptor, second, secondPending);
    const firstSubscription = firstResult.subscribe();
    const secondSubscription = secondResult.subscribe();
    expect(capacity.inFlight).toBe(2);
    try {
      runRequest(interceptor, rejected, new Observable());
      throw new Error('Expected the excess request to be rejected');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      expect((error as HttpException).getStatus()).toBe(503);
    }
    expect(rejected.res.setHeader).toHaveBeenCalledWith('Retry-After', '1');

    firstPending.complete();
    secondPending.complete();
    firstSubscription.unsubscribe();
    secondSubscription.unsubscribe();
    expect(capacity.inFlight).toBe(0);
    expect(first.req.file.buffer).toEqual(Buffer.alloc(0));
    expect(second.req.file.buffer).toEqual(Buffer.alloc(0));
  });

  it('releases the slot and image buffer when the downstream upload handler fails', async () => {
    const capacity = new UploadCapacityService({ uploadMaxConcurrent: 1 });
    const interceptor = new UploadCapacityInterceptor(capacity);
    const requestContext = context(Buffer.from('failed image'));
    const failure = new Error('upload handler failed');
    const result = runRequest(interceptor, requestContext, throwError(() => failure));

    await new Promise<void>((resolve) => result.subscribe({ error: () => resolve() }));
    expect(capacity.inFlight).toBe(0);
    expect(requestContext.req.file.buffer).toEqual(Buffer.alloc(0));
  });
});
