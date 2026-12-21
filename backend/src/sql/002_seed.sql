-- Development only. Use the generated ID so the next portal insert stays valid.
DO $$
DECLARE
    project_id integer;
BEGIN
    SELECT cd_project INTO project_id FROM projects
    WHERE ado_organization = 'example-org' AND ado_project = 'Tier1'
      AND ds_project_name = 'Tier1 Android Tablet';

    IF project_id IS NULL THEN
        INSERT INTO projects (ds_project_name, ado_organization, ado_project)
        VALUES ('Tier1 Android Tablet', 'example-org', 'Tier1')
        RETURNING cd_project INTO project_id;
    END IF;

    INSERT INTO ota_release (cd_project, version, ado_build_id, published_at, is_active)
    VALUES
        (project_id, '1.0.1', 101, extract(epoch FROM DATE '2026-01-01'), 1),
        (project_id, '1.0.2', 102, extract(epoch FROM DATE '2026-01-02'), 1),
        (project_id, '1.0.3', 103, extract(epoch FROM DATE '2026-01-03'), 0)
    ON CONFLICT (cd_project, version) DO NOTHING;

    INSERT INTO credential (cd_project, secret_ref, expires_at, is_active)
    VALUES (project_id, 'ADO_PAT', extract(epoch FROM DATE '2027-01-01'), 0)
    ON CONFLICT (cd_project, secret_ref) DO NOTHING;
END;
$$;
