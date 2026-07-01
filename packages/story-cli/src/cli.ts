#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { createRpcClient, isStreamingChannel, RpcError } from './client';
import { describeChannel, describeChannels } from './schema';
import { doctor, projectNew, charAdd, relAdd, sceneNew, play, trace as traceFlow } from './flows';
import { formatDoctorReport, formatTrace } from './format';

type ParsedArgs = {
  readonly positionals: string[];
  readonly flags: Record<string, string | boolean>;
};

/** Minimal hand-rolled argv parser: `--flag value`, `--bool` (no value / next token is a flag), positionals. */
function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags: Record<string, string | boolean> = {};

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === undefined) {
      continue;
    }

    if (token.startsWith('--')) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i += 1;
      }
    } else {
      positionals.push(token);
    }
  }

  return { positionals, flags };
}

function flagString(flags: Record<string, string | boolean>, key: string): string | undefined {
  const value = flags[key];
  return typeof value === 'string' ? value : undefined;
}

function requireFlagString(flags: Record<string, string | boolean>, key: string): string {
  const value = flagString(flags, key);
  if (value === undefined) {
    throw new Error(`Обязательный параметр --${key} не задан.`);
  }
  return value;
}

function flagNumber(flags: Record<string, string | boolean>, key: string): number | undefined {
  const raw = flagString(flags, key);
  if (raw === undefined) {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isFinite(value)) {
    throw new Error(`Параметр --${key} должен быть числом, получено: ${raw}`);
  }
  return value;
}

async function readJsonArg(raw: string): Promise<unknown> {
  const text = raw.startsWith('@') ? await readFile(raw.slice(1), 'utf8') : raw;
  return JSON.parse(text);
}

function printUsage(): void {
  console.log(`Headless-CLI для infinity-chat (story-runtime control plane).

Использование: npm run story -- <команда> [аргументы]

Команды:
  describe [channel]                          Список каналов или JSON-схема входа/выхода одного канала.
  doctor [--project P]                         Проверка здоровья конфигурации (модели/провайдеры/сервер).
  project new --title T [--template X]         Создать сюжетный проект (шаблон по умолчанию: slice-of-life).
  char add --project P --name N
            [--role R] [--personality P] [--secret S]
                                                Добавить персонажа в кодекс проекта.
  rel add --project P --from A --to B --type T [--secret]
                                                Добавить связь (holder = A) между сущностями.
  scene new --project P --title T --present a,b,c
            [--location L] [--opening O] [--max-reactors N]
                                                Создать и подтвердить сцену.
  play --project P --session S "<текст>"       Отправить ход и показать ответ + трассу.
  trace --session S --message M                Показать трассу по assistantMessageId.
  rpc <channel> <json|@file.json>              Прямой вызов канала (escape hatch).

Переменные окружения:
  INFINITY_RPC_URL     Базовый URL сервера (по умолчанию http://127.0.0.1:17010)
  INFINITY_API_TOKEN   Bearer-токен, если сервер требует авторизацию
`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const { positionals, flags } = parseArgs(argv);
  const [command, ...rest] = positionals;

  if (command === undefined || flags.help === true) {
    printUsage();
    return;
  }

  const client = createRpcClient();

  switch (command) {
    case 'describe': {
      const channel = rest[0];
      if (channel === undefined) {
        for (const name of describeChannels()) {
          console.log(name);
        }
        return;
      }
      console.log(JSON.stringify(describeChannel(channel), null, 2));
      return;
    }

    case 'doctor': {
      const projectId = flagString(flags, 'project');
      const report = await doctor(client, projectId === undefined ? {} : { projectId });
      console.log(formatDoctorReport(report));
      if (!report.ok) {
        process.exitCode = 1;
      }
      return;
    }

    case 'project': {
      const sub = rest[0];
      if (sub === 'new') {
        const title = requireFlagString(flags, 'title');
        const template = flagString(flags, 'template');
        const result = await projectNew(client, template === undefined ? { title } : { title, template });
        console.log(JSON.stringify(result.project, null, 2));
        return;
      }
      throw new Error(`Неизвестная подкоманда: project ${sub ?? ''}`);
    }

    case 'char': {
      const sub = rest[0];
      if (sub === 'add') {
        const projectId = requireFlagString(flags, 'project');
        const name = requireFlagString(flags, 'name');
        const role = flagString(flags, 'role');
        const personality = flagString(flags, 'personality');
        const secret = flagString(flags, 'secret');
        const entity = await charAdd(client, {
          projectId,
          name,
          ...(role === undefined ? {} : { role }),
          ...(personality === undefined ? {} : { personality }),
          ...(secret === undefined ? {} : { secret }),
        });
        console.log(JSON.stringify(entity, null, 2));
        return;
      }
      throw new Error(`Неизвестная подкоманда: char ${sub ?? ''}`);
    }

    case 'rel': {
      const sub = rest[0];
      if (sub === 'add') {
        const projectId = requireFlagString(flags, 'project');
        const from = requireFlagString(flags, 'from');
        const to = requireFlagString(flags, 'to');
        const type = requireFlagString(flags, 'type');
        const secret = flags.secret === true;
        const relation = await relAdd(client, { projectId, from, to, type, secret });
        console.log(JSON.stringify(relation, null, 2));
        return;
      }
      throw new Error(`Неизвестная подкоманда: rel ${sub ?? ''}`);
    }

    case 'scene': {
      const sub = rest[0];
      if (sub === 'new') {
        const projectId = requireFlagString(flags, 'project');
        const title = requireFlagString(flags, 'title');
        const present = requireFlagString(flags, 'present')
          .split(',')
          .map((value) => value.trim())
          .filter((value) => value.length > 0);
        const location = flagString(flags, 'location');
        const opening = flagString(flags, 'opening');
        const maxReactors = flagNumber(flags, 'max-reactors');
        const session = await sceneNew(client, {
          projectId,
          title,
          present,
          ...(location === undefined ? {} : { location }),
          ...(opening === undefined ? {} : { opening }),
          ...(maxReactors === undefined ? {} : { maxReactors }),
        });
        console.log(JSON.stringify(session, null, 2));
        return;
      }
      throw new Error(`Неизвестная подкоманда: scene ${sub ?? ''}`);
    }

    case 'play': {
      const projectId = requireFlagString(flags, 'project');
      const sessionId = requireFlagString(flags, 'session');
      const text = rest[0];
      if (text === undefined) {
        throw new Error('Текст хода не задан. Использование: story play --project P --session S "<текст>"');
      }
      const result = await play(client, { projectId, sessionId, text });
      console.log(result.proseText);
      console.log('');
      console.log(formatTrace(result.trace));
      return;
    }

    case 'trace': {
      const sessionId = requireFlagString(flags, 'session');
      const assistantMessageId = requireFlagString(flags, 'message');
      const result = await traceFlow(client, { sessionId, assistantMessageId });
      console.log(formatTrace(result));
      return;
    }

    case 'rpc': {
      const channel = rest[0];
      if (channel === undefined) {
        throw new Error('Использование: story rpc <channel> <json|@file.json>');
      }
      const rawPayload = rest[1];
      const payload = rawPayload === undefined ? undefined : await readJsonArg(rawPayload);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- raw escape hatch, intentionally untyped
      const anyClient = client as any;
      const result = isStreamingChannel(channel)
        ? await anyClient.rpcStream(channel, payload, (delta: unknown) =>
            console.error(`[stream] ${JSON.stringify(delta)}`),
          )
        : await anyClient.rpc(channel, payload);
      console.log(JSON.stringify(result, null, 2));
      return;
    }

    default:
      printUsage();
      throw new Error(`Неизвестная команда: ${command}`);
  }
}

main().catch((error: unknown) => {
  if (error instanceof RpcError) {
    console.error(`Ошибка [${error.code}]: ${error.message}`);
  } else if (error instanceof Error) {
    console.error(`Ошибка: ${error.message}`);
  } else {
    console.error('Неизвестная ошибка', error);
  }
  process.exitCode = 1;
});
