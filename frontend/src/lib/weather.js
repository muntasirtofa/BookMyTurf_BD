import { useQuery } from '@tanstack/react-query';

const URL = 'https://api.open-meteo.com/v1/forecast?latitude=23.81&longitude=90.41&hourly=precipitation_probability,temperature_2m&timezone=Asia%2FDhaka&forecast_days=9';

/** The Dhaka forecast for one hour, or null while loading, too far ahead or out of reach. It is a bonus, so problems stay silent. */
export function useWeather(date, time) {
  const { data } = useQuery({ queryKey: ['weather'], staleTime: 3_600_000, gcTime: 3_600_000, retry: false, queryFn: async () => (await fetch(URL, { credentials: 'omit', referrerPolicy: 'no-referrer' })).json() });
  const i = date && time ? data?.hourly?.time?.indexOf(`${date}T${time.slice(0, 2)}:00`) ?? -1 : -1;
  const rain = data?.hourly?.precipitation_probability?.[i], temp = data?.hourly?.temperature_2m?.[i];
  return typeof rain === 'number' && typeof temp === 'number' ? { rain, temp: Math.round(temp) } : null;
}
