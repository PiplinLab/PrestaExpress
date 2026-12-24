-- Las tasas se pactan por mes. Con 6 decimales, 5 % mensual sobre $1.000.000
-- daba $50.010 en vez de $50.000.
alter table public.solicitudes alter column tasa_diaria type numeric(12, 10);
alter table public.condiciones alter column tasa_diaria type numeric(12, 10);
