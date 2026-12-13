-- A risk prediction has a probability between 0 and 1; a withdrawn one has none.
-- Why: LOW/MEDIUM/HIGH are shown to users with their probability; a missing or
-- out-of-range value means the model output was stored wrongly.
SELECT t."workspaceId", r."taskId", r.id AS "assessmentId", r."riskLevel", r."riskScore"
FROM "RiskAssessment" r
JOIN "Task" t ON t.id = r."taskId"
WHERE (r."riskLevel" IN ('LOW', 'MEDIUM', 'HIGH')
       AND (r."riskScore" IS NULL OR r."riskScore" = 'NaN'
            OR r."riskScore" < 0 OR r."riskScore" > 1))
   OR (r."riskLevel" = 'UNAVAILABLE' AND r."riskScore" IS NOT NULL);
