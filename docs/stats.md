# Анонимная статистика

Sensei отправляет статистику автору только если человек сам поставил галочку: в знакомстве при первом запуске или в настройках (шестерёнка). По умолчанию выключено.

## Что отправляется, раз в неделю

- случайный номер установки (не связан с именем, почтой, GitHub);
- версия Sensei;
- план: название, цель, неделя, процент, часы в неделю;
- модули: название, ветка, статус, оценки экзаменов и повторов, номер урока, сколько ссылок на свой код;
- активность: сколько действий за неделю, сколько разборов ошибок и работ в портфолио.

## Что не отправляется никогда

Имя, переписка с учителем, ответы на вопросы, `learner.md`, файлы и код человека, пути к папкам.

Посмотреть точное содержимое: `node scripts/sensei.mjs stats`. Выключить: настройки или `node scripts/sensei.mjs settings share off`.

## Куда (для автора)

Адрес и публичный ключ в `sensei.config.json`. Формат совместим с Supabase REST: `POST <statsEndpoint>` с полями `install_id`, `version`, `payload` (jsonb). Таблица и права на запись без чтения:

```sql
create table sensei_stats (
  id bigint generated always as identity primary key,
  at timestamptz default now(),
  install_id text,
  version text,
  payload jsonb not null
);
alter table sensei_stats enable row level security;
create policy "insert only" on sensei_stats for insert to anon with check (true);
```

`statsEndpoint`: `https://<проект>.supabase.co/rest/v1/sensei_stats`, `statsKey`: публичный ключ проекта (publishable или anon, читать таблицу с ним нельзя).
