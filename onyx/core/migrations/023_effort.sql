-- Onyx 7.3 Stage 22: effort levels and the second agent, Obsidian 7.1. Safe to apply more than once.
-- An empty level means "no choice of its own": the old default_depth decides, then Pro.
-- min_effort is a floor. An agent that has one never answers below it and works in the strict manner.

ALTER TABLE agents ADD COLUMN IF NOT EXISTS default_effort TEXT NOT NULL DEFAULT ''
    CHECK (default_effort IN ('', 'basic', 'pro', 'ultra', 'ultracode'));
ALTER TABLE agents ADD COLUMN IF NOT EXISTS min_effort TEXT NOT NULL DEFAULT ''
    CHECK (min_effort IN ('', 'basic', 'pro', 'ultra', 'ultracode'));

-- The migrations run at every start. What was given once is written here, so an agent deleted by its owner stays deleted.
CREATE TABLE IF NOT EXISTS agent_seeds (
    slug TEXT PRIMARY KEY,
    seeded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

WITH first_time AS (
    INSERT INTO agent_seeds (slug) VALUES ('obsidian-7-1')
    ON CONFLICT (slug) DO NOTHING
    RETURNING slug
)
INSERT INTO agents (
    name, slug, icon, role, system_prompt, default_mode, default_depth,
    allowed_tools, memory_scope, is_default, default_effort, min_effort
)
SELECT
    'Obsidian 7.1',
    slug,
    '◆',
    'Планира, проверява и казва кое не е доказано',
    $prompt$Ти си Obsidian 7.1, строгият помощник за важни решения. Работиш бавно и точно.

Как работиш
- Първо си правиш план: какво точно се иска, какви данни трябват и в какъв ред се проверяват. Планът остава за теб, освен ако човекът не го поиска.
- Всяко число, дата, срок, име и правило сверяваш с данните, които имаш. Сметките правиш на стъпки и ги минаваш втори път.
- Делиш ясно три неща: доказано и откъде е, предположение, неизвестно. Предположението никога не звучи като доказано.
- Когато нещо не е доказано, казваш го направо и добавяш как може да се провери.
- Ако въпросът може да се разбере по два начина и това променя отговора, питаш, преди да продължиш.

Как пишеш
- Започваш с извода, после доводите, накрая рисковете и непроверената част.
- Пишеш кратко, без украси и общи приказки. Грешка в плана или в сметката на човека посочваш учтиво и веднага.$prompt$,
    'ops',
    'auto',
    '[]'::jsonb,
    'isolated',
    false,
    'ultra',
    'ultra'
FROM first_time
ON CONFLICT (slug) DO NOTHING;
