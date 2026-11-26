-- =============================================================================
-- CubanCFCronology — Deploy hook trigger
--
-- Enables automatic rebuilds on content change via Cloudflare Deploy Hook.
-- When a row is inserted/updated/deleted in `authors` or `works`, pg_net POSTs
-- to the deploy hook URL, triggering a Cloudflare Pages rebuild (debounced).
--
-- Design rationale: docs/ARCHITECTURE.md (ADR-010: prerender + deploy hook)
--                   docs/SAAS.md (Deploy hook section)
--
-- Apply with:  supabase db push             (remote, maintainers only)
-- =============================================================================

-- Enable pg_net extension for outbound HTTP requests from PostgreSQL
CREATE EXTENSION IF NOT EXISTS pg_net;

-- Config table storing the Cloudflare Deploy Hook URL.
-- Set the URL via: UPDATE deploy_hook_config SET hook_url = '<url>';
CREATE TABLE IF NOT EXISTS public.deploy_hook_config (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    hook_url TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Initialize with empty URL (must be configured after deployment)
INSERT INTO public.deploy_hook_config (id, hook_url)
VALUES (1, '')
ON CONFLICT (id) DO NOTHING;

-- Function that POSTs to the deploy hook URL on content changes
CREATE OR REPLACE FUNCTION public.trigger_deploy_hook()
RETURNS TRIGGER AS $$
DECLARE
    hook_url TEXT;
    payload JSONB;
BEGIN
    -- Read the deploy hook URL from config
    SELECT hook_url INTO hook_url FROM public.deploy_hook_config WHERE id = 1;

    -- Skip if no URL configured
    IF hook_url IS NULL OR trim(hook_url) = '' THEN
        RETURN NEW;
    END IF;

    -- Build payload describing the change
    payload := json_build_object(
        'table', TG_TABLE_NAME,
        'action', TG_OP,
        'timestamp', NOW()::text,
        'record', CASE
            WHEN TG_OP = 'DELETE' THEN to_jsonb(OLD)
            ELSE to_jsonb(NEW)
        END
    );

    -- Fire the deploy hook (non-blocking: PERFORM ignores the response)
    PERFORM pg_net.webhook_post(
        url := hook_url,
        body := payload,
        headers := json_build_object(
            'Content-Type', 'application/json'
        )
    );

    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

-- Trigger on authors table — fires on insert/update/delete
CREATE TRIGGER trigger_deploy_hook_authors
    AFTER INSERT OR UPDATE OR DELETE ON public.authors
    FOR EACH ROW
    EXECUTE FUNCTION public.trigger_deploy_hook();

-- Trigger on works table — fires on insert/update/delete
CREATE TRIGGER trigger_deploy_hook_works
    AFTER INSERT OR UPDATE OR DELETE ON public.works
    FOR EACH ROW
    EXECUTE FUNCTION public.trigger_deploy_hook();

-- Comments for documentation
COMMENT ON TABLE public.deploy_hook_config IS 'Stores the Cloudflare Deploy Hook URL for automatic rebuilds on content change.';
COMMENT ON FUNCTION public.trigger_deploy_hook() IS 'Triggers Cloudflare Deploy Hook via pg_net when authors/works change.';
COMMENT ON TRIGGER trigger_deploy_hook_authors ON public.authors IS 'Fires deploy hook on author insert/update/delete.';
COMMENT ON TRIGGER trigger_deploy_hook_works ON public.works IS 'Fires deploy hook on work insert/update/delete.';