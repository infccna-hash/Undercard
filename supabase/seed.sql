-- Weekly assignments, anchored to the current week so a fresh project always has one live.
-- Small, legal, safe nudges out of routine. Edit freely.
insert into public.assignments (week_start, title, body, respect_reward)
select (date_trunc('week', current_date) + make_interval(weeks => t.n))::date, t.title, t.body, t.reward
from (values
  (-1, 'Take the long way',    'Walk or ride home by a route you have never taken. Notice one thing you would have missed.', 5),
  ( 0, 'Unplug after dark',    'One evening this week: phone off from 8 pm until morning. Write down what you did instead.', 8),
  ( 1, 'Cook something new',   'Make a dish you have never cooked, from scratch, and feed someone besides yourself.', 6),
  ( 2, 'Say hello',            'Start a real conversation with a neighbour or coworker you have never properly talked to.', 6),
  ( 3, 'Get rid of five things','Donate, sell or recycle five things you own but do not use.', 5),
  ( 4, 'Beat the sun',         'Get up before sunrise once and spend the first hour outside.', 8)
) as t(n, title, body, reward)
on conflict (week_start) do nothing;
