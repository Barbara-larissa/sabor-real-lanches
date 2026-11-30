GRANT SELECT, INSERT, UPDATE ON public.pedidos TO service_role;
CREATE UNIQUE INDEX IF NOT EXISTS pedidos_external_reference_key ON public.pedidos (external_reference);