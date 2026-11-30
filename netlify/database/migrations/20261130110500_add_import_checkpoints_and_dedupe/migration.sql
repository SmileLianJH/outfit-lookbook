CREATE TABLE IF NOT EXISTS import_checkpoints (
  source_document_id UUID PRIMARY KEY REFERENCES source_documents(id),
  last_job_id UUID REFERENCES import_jobs(id),
  next_page_number INTEGER NOT NULL DEFAULT 1,
  next_look_index INTEGER NOT NULL DEFAULT 0,
  last_checkpoint_label TEXT NOT NULL DEFAULT '',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 先终止历史遗留的重复活动任务，再建立单活动任务约束。
WITH ranked_active_jobs AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY source_document_id
      ORDER BY created_at DESC, id DESC
    ) AS row_number
  FROM import_jobs
  WHERE status IN ('queued', 'processing')
)
UPDATE import_jobs AS job
SET
  status = 'failed',
  error_message = COALESCE(
    job.error_message,
    '检测到重复活动任务，已终止较早任务'
  ),
  updated_at = NOW()
FROM ranked_active_jobs
WHERE job.id = ranked_active_jobs.id
  AND ranked_active_jobs.row_number > 1;

CREATE UNIQUE INDEX IF NOT EXISTS import_jobs_active_per_document_unique
  ON import_jobs (source_document_id)
  WHERE status IN ('queued', 'processing');

-- 为现有 PDF 建立断点；旧任务只记录到页级，后续从下一页继续。
INSERT INTO import_checkpoints (
  source_document_id,
  last_job_id,
  next_page_number,
  next_look_index,
  last_checkpoint_label
)
SELECT
  document.id,
  latest_job.id,
  CASE
    WHEN COALESCE(latest_job.processed_pages, 0) <= 0 THEN 1
    WHEN document.page_count > 0 THEN
      LEAST(document.page_count, latest_job.processed_pages + 1)
    ELSE latest_job.processed_pages + 1
  END,
  0,
  CASE
    WHEN COALESCE(latest_job.processed_pages, 0) <= 0 THEN '从第 1 页开始'
    ELSE CONCAT('已记录到第 ', latest_job.processed_pages, ' 页')
  END
FROM source_documents AS document
LEFT JOIN LATERAL (
  SELECT id, processed_pages
  FROM import_jobs
  WHERE source_document_id = document.id
  ORDER BY created_at DESC
  LIMIT 1
) AS latest_job ON TRUE
ON CONFLICT (source_document_id) DO NOTHING;

-- 旧版本的穿搭图片键包含任务 ID；按页和裁剪序号识别并隐藏重复记录。
WITH ranked_looks AS (
  SELECT
    id,
    ROW_NUMBER() OVER (
      PARTITION BY
        source_document_id,
        page_number,
        REGEXP_REPLACE(image_key, '^looks/[^/]+/', '')
      ORDER BY
        (image_key LIKE 'looks/' || source_document_id::text || '/%') DESC,
        created_at ASC,
        id ASC
    ) AS row_number
  FROM looks
)
UPDATE looks AS look
SET excluded = TRUE
FROM ranked_looks
WHERE look.id = ranked_looks.id
  AND ranked_looks.row_number > 1;

-- 历史任务的校对项不再计入当前统计，但保留记录用于审计。
WITH latest_jobs AS (
  SELECT DISTINCT ON (source_document_id)
    id,
    source_document_id
  FROM import_jobs
  ORDER BY source_document_id, created_at DESC, id DESC
)
UPDATE review_issues AS issue
SET resolved = TRUE
FROM import_jobs AS job
JOIN latest_jobs AS latest
  ON latest.source_document_id = job.source_document_id
WHERE issue.job_id = job.id
  AND job.id <> latest.id
  AND issue.resolved = FALSE;

CREATE UNIQUE INDEX IF NOT EXISTS looks_document_page_image_unique
  ON looks (source_document_id, page_number, image_key);
