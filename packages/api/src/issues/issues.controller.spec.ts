import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { IssuesController } from './issues.controller';
import { IssuesService } from './issues.service';

describe('IssuesController', () => {
  let app: INestApplication;
  let findPublished: jest.Mock;
  let listPublished: jest.Mock;
  let findNeighbours: jest.Mock;
  const server = () => app.getHttpServer() as App;

  beforeEach(async () => {
    findPublished = jest.fn();
    listPublished = jest.fn().mockResolvedValue([]);
    findNeighbours = jest
      .fn()
      .mockResolvedValue({ previous: null, next: null });
    const moduleRef = await Test.createTestingModule({
      controllers: [IssuesController],
      providers: [
        {
          provide: IssuesService,
          useValue: { findPublished, listPublished, findNeighbours },
        },
      ],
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
    findNeighbours.mockResolvedValue({
      previous: { issueDate: '2026-12-18', title: 'Friday' },
      next: null,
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
      previous: { issueDate: '2026-12-18', title: 'Friday' },
      next: null,
    });
    expect(Object.keys(body).sort()).toEqual([
      'issueDate',
      'markdown',
      'newsletter',
      'next',
      'previous',
      'sentAt',
      'title',
    ]);
    expect(findPublished).toHaveBeenCalledWith('ai', '2026-12-19');
    expect(findNeighbours).toHaveBeenCalledWith('ai', '2026-12-19');
  });

  it('returns 404 for a draft or missing issue', async () => {
    findPublished.mockResolvedValue(null);

    await request(server())
      .get('/newsletters/ai/issues/2026-12-19')
      .expect(404);

    expect(findNeighbours).not.toHaveBeenCalled();
  });

  it.each([
    ['/newsletters/unknown/issues/2026-12-19'],
    ['/newsletters/ai/issues/2026-02-30'],
    ['/newsletters/ai/issues/2026-12-1'],
    ['/newsletters/ai/issues/latest'],
  ])('returns 400 for %s without touching the database', async (url) => {
    await request(server()).get(url).expect(400);

    expect(findPublished).not.toHaveBeenCalled();
    expect(findNeighbours).not.toHaveBeenCalled();
  });

  it('lists sent issues with exactly the public fields, in order', async () => {
    listPublished.mockResolvedValue([
      {
        uuid: 'secret-uuid-2',
        issueDate: '2026-12-19',
        title: 'Saturday',
        markdown: 'md',
        sentAt: new Date('2026-12-19T11:00:05.000Z'),
      },
      {
        uuid: 'secret-uuid-1',
        issueDate: '2026-12-18',
        title: 'Friday',
        markdown: 'md',
        sentAt: new Date('2026-12-18T11:00:05.000Z'),
      },
    ]);

    const response = await request(server())
      .get('/newsletters/ai/issues')
      .expect(200);

    expect(response.body).toStrictEqual({
      newsletter: 'ai',
      issues: [
        {
          issueDate: '2026-12-19',
          title: 'Saturday',
          sentAt: '2026-12-19T11:00:05.000Z',
        },
        {
          issueDate: '2026-12-18',
          title: 'Friday',
          sentAt: '2026-12-18T11:00:05.000Z',
        },
      ],
    });
    expect(listPublished).toHaveBeenCalledWith('ai');
  });

  it('returns an empty list when nothing has been sent', async () => {
    const response = await request(server())
      .get('/newsletters/ai/issues')
      .expect(200);

    expect(response.body).toStrictEqual({ newsletter: 'ai', issues: [] });
  });

  it('returns 400 for the list of an unknown newsletter', async () => {
    await request(server()).get('/newsletters/unknown/issues').expect(400);

    expect(listPublished).not.toHaveBeenCalled();
  });
});
