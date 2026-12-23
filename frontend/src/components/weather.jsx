import { CloudRain, CloudSun } from 'lucide-react';
import { useWeather } from '../lib/weather.js';

export function Weather({ date, time, className = '' }) {
  const w = useWeather(date, time);
  if (!w) return null;
  const Icon = w.rain >= 40 ? CloudRain : CloudSun;
  return <p className={`flex flex-wrap items-center gap-x-2 ${className}`}><Icon className="size-5 flex-none" aria-hidden="true" />{w.temp}°C, {w.rain}% chance of rain{w.rain >= 60 && '. Take a towel'} <a className="link text-[0.85rem] opacity-75" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></p>;
}
