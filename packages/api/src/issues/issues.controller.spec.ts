import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { IssuesController } from './issues.controller';
import { IssuesService } from './issues.service';

describe('IssuesController', () => {
  let app: INestApplication;
  let findPublished: jest.Mock;
  const server = () => app.getHttpServer() as App;

  beforeEach(async () => {
    findPublished = jest.fn();
    const moduleRef = await Test.createTestingModule({
      controllers: [IssuesController],
      providers: [{ provide: IssuesService, useValue: { findPublished } }],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterEach(() => app.close());

  it('returns a sent issue with exactly the public fields', async () => {
    findPublished.mockResolvedValue({
      uuid: 'secret-uuid',
      createdAt: new Date(),
      updatedAt: new Date(),
      deletedAt: null,
      newsletter: 'ai',
      issueDate: '2026-12-19',
      title: 'Saturday, December 19, 2026',
      markdown: 'md',
      sentAt: new Date('2026-12-19T11:00:05.000Z'),
    });

    const response = await request(server())
      .get('/newsletters/ai/issues/2026-12-19')
      .expect(200);

    const body = response.body as Record<string, unknown>;
    expect(body).toEqual({
      newsletter: 'ai',
      issueDate: '2026-12-19',
      title: 'Saturday, December 19, 2026',
      markdown: 'md',
      sentAt: '2026-12-19T11:00:05.000Z',
    });
    expect(Object.keys(body).sort()).toEqual([
      'issueDate',
      'markdown',
      'newsletter',
      'sentAt',
      'title',
    ]);
    expect(findPublished).toHaveBeenCalledWith('ai', '2026-12-19');
  });

  it('returns 404 for a draft or missing issue', async () => {
    findPublished.mockResolvedValue(null);

    await request(server())
      .get('/newsletters/ai/issues/2026-12-19')
      .expect(404);
  });

  it.each([
    ['/newsletters/unknown/issues/2026-12-19'],
    ['/newsletters/ai/issues/2026-02-30'],
    ['/newsletters/ai/issues/2026-12-1'],
    ['/newsletters/ai/issues/latest'],
  ])('returns 400 for %s without touching the database', async (url) => {
    await request(server()).get(url).expect(400);

    expect(findPublished).not.toHaveBeenCalled();
  });
});
