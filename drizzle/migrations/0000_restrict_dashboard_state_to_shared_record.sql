DROP POLICY "Anyone can update shared dashboard" ON public.dashboard_state;
DROP POLICY "Anyone can create shared dashboard" ON public.dashboard_state;
DROP POLICY "Anyone can read shared dashboard" ON public.dashboard_state;

CREATE POLICY "Anyone can read shared dashboard"
ON public.dashboard_state
FOR SELECT
TO public
USING (id = 'shared');

CREATE POLICY "Anyone can create shared dashboard"
ON public.dashboard_state
FOR INSERT
TO public
WITH CHECK (id = 'shared');

CREATE POLICY "Anyone can update shared dashboard"
ON public.dashboard_state
FOR UPDATE
TO public
USING (id = 'shared')
WITH CHECK (id = 'shared');