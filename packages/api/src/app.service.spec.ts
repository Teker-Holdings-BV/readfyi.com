import { AppService } from './app.service';

describe('AppService', () => {
  it('should return "Hello World!"', () => {
    expect(new AppService().getHello()).toBe('Hello World!');
  });
});
