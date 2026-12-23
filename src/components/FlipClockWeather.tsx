import React, { useEffect, useMemo, useState } from 'react';
import { Mic } from 'lucide-react';
import { WeatherState } from '../types/app';

function julianDay(day: number, month: number, year: number): number {
  const a = Math.floor((14 - month) / 12), y = year + 4800 - a, m = month + 12 * a - 3;
  let jd = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - Math.floor(y / 100) + Math.floor(y / 400) - 32045;
  if (jd < 2299161) jd = day + Math.floor((153 * m + 2) / 5) + 365 * y + Math.floor(y / 4) - 32083;
  return jd;
}
function newMoon(k: number): number {
  const t=k/1236.85,t2=t*t,t3=t2*t,dr=Math.PI/180;
  let jd=2415020.75933+29.53058868*k+0.0001178*t2-0.000000155*t3;
  jd+=0.00033*Math.sin((166.56+132.87*t-0.009173*t2)*dr);
  const m=359.2242+29.10535608*k-0.0000333*t2-0.00000347*t3;
  const mp=306.0253+385.81691806*k+0.0107306*t2+0.00001236*t3;
  const f=21.2964+390.67050646*k-0.0016528*t2-0.00000239*t3;
  let c=(0.1734-0.000393*t)*Math.sin(m*dr)+0.0021*Math.sin(2*dr*m);
  c-=0.4068*Math.sin(mp*dr)+0.0161*Math.sin(2*dr*mp)+0.0004*Math.sin(3*dr*mp);
  c+=0.0104*Math.sin(2*dr*f)-0.0051*Math.sin(dr*(m+mp));
  c-=0.0074*Math.sin(dr*(m-mp))+0.0004*Math.sin(dr*(2*f+m));
  c-=0.0004*Math.sin(dr*(2*f-m))-0.0006*Math.sin(dr*(2*f+mp));
  c+=0.0010*Math.sin(dr*(2*f-mp))+0.0005*Math.sin(dr*(2*mp+m));
  const dt=t < -11 ? 0.001+0.000839*t+0.0002261*t2-0.00000845*t3-0.000000081*t*t3 : -0.000278+0.000265*t+0.000262*t2;
  return jd+c-dt;
}
function sunSector(day:number):number {
  const t=(day-2451545.0)/36525,t2=t*t,dr=Math.PI/180;
  const m=357.52910+35999.05030*t-0.0001559*t2-0.00000048*t*t2;
  const l0=280.46645+36000.76983*t+0.0003032*t2;
  const dl=(1.914600-0.004817*t-0.000014*t2)*Math.sin(dr*m)+(0.019993-0.000101*t)*Math.sin(2*dr*m)+0.000290*Math.sin(3*dr*m);
  let l=(l0+dl)*dr;l-=Math.PI*2*Math.floor(l/(Math.PI*2));return Math.floor(l/Math.PI*6);
}
function newMoonDay(k:number):number{return Math.floor(newMoon(k)+0.5+7/24);}
function month11(year:number):number{const off=julianDay(31,12,year)-2415021,k=Math.floor(off/29.530588853);let nm=newMoonDay(k);if(sunSector(nm-0.5-7/24)>=9)nm=newMoonDay(k-1);return nm;}
function leapOffset(a11:number):number{const k=Math.floor(0.5+(a11-2415021.076998695)/29.530588853);let last=0,i=1,arc=sunSector(newMoonDay(k+i)-0.5-7/24);do{last=arc;i++;arc=sunSector(newMoonDay(k+i)-0.5-7/24);}while(arc!==last&&i<14);return i-1;}
function lunarDate(date:Date):{day:number;month:number;leap:boolean}{
  const dayNo=julianDay(date.getDate(),date.getMonth()+1,date.getFullYear());
  const k=Math.floor((dayNo-2415021.076998695)/29.530588853);
  let start=newMoonDay(k+1);if(start>dayNo)start=newMoonDay(k);
  let a11=month11(date.getFullYear()),b11=a11,year:number;
  if(a11>=start){year=date.getFullYear();a11=month11(year-1);}else{year=date.getFullYear()+1;b11=month11(year+1);}
  const lunarDay=dayNo-start+1,diff=Math.floor((start-a11)/29),offset=diff+11;
  let month=offset,leap=false;
  if(b11-a11>365){const leapDiff=leapOffset(a11);if(diff>=leapDiff){month=diff+10;if(diff===leapDiff)leap=true;}}
  if(month>12)month-=12;
  return {day:lunarDay,month,leap};
}
function weatherGlyph(condition?:string, code?:number):string{
  if (typeof code === 'number' && code >= 0) {
    if (code === 0) return '☀️';
    if (code === 1 || code === 2) return '⛅';
    if (code === 3) return '☁️';
    if (code === 45 || code === 48) return '🌫️';
    if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return '🌧️';
    if (code === 95 || code === 96 || code === 99) return '⛈️';
    if ((code >= 71 && code <= 77) || code === 85 || code === 86) return '❄️';
  }
  const s=(condition||'').toLocaleLowerCase('vi-VN');
  if(/dông|giông|sấm|bão|thunder|storm/.test(s))return '⛈️';
  if(/mưa|rain|shower|drizzle/.test(s))return '🌧️';
  if(/sương|fog|mist/.test(s))return '🌫️';
  if(/âm u|nhiều mây|overcast/.test(s))return '☁️';
  if(/mây|cloud/.test(s))return '⛅';
  if(/nắng|quang|clear|sun/.test(s))return '☀️';
  return '⌁';
}
interface Props { weather: WeatherState|null; weatherLoading:boolean; onRefreshWeather:()=>void; onActivateAssistant:()=>void; }
export const FlipClockWeather:React.FC<Props>=({weather,weatherLoading,onRefreshWeather,onActivateAssistant})=>{
  const [now,setNow]=useState(()=>new Date());
  useEffect(()=>{const id=window.setInterval(()=>setNow(new Date()),1000);return()=>window.clearInterval(id);},[]);
  const hour=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',hour12:false}).slice(0,2);
  const minute=now.toLocaleTimeString('en-GB',{timeZone:'Asia/Ho_Chi_Minh',minute:'2-digit'}).slice(0,2);
  const date=new Date(now.toLocaleString('en-US',{timeZone:'Asia/Ho_Chi_Minh'}));
  const lunar=useMemo(()=>lunarDate(date),[date.getFullYear(),date.getMonth(),date.getDate()]);
  const solar=date.toLocaleDateString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',weekday:'long',day:'2-digit',month:'long'});
  const glyph=weatherGlyph(weather?.condition, weather?.weatherCode);
  return <section className="vl-flip-card" aria-label="Đồng hồ và thời tiết">
    <div className="vl-flip-top">
      <div className="vl-flip-tile" key={'h'+hour}>{hour}</div>
      <button type="button" className="vl-ruby-mic" onClick={onActivateAssistant} aria-label="Kích hoạt Trợ lý công việc" title="Gọi Trợ lý công việc"><Mic className="vl-mic-core" size={25}/></button>
      <div className="vl-flip-tile" key={'m'+minute}>{minute}</div>
      <button type="button" className="vl-wx-overlay" onClick={onRefreshWeather} disabled={weatherLoading} aria-label="Cập nhật thời tiết" title="Cập nhật thời tiết"><span className="vl-wx-ico">{glyph}</span></button>
    </div>
    <div className="vl-flip-bottom">
      <div className="vl-meta-col">
        <div className="vl-solar">{solar}</div>
        <div className="vl-lunar">Âm lịch {lunar.day}/{lunar.month}{lunar.leap?' nhuận':''}</div>
        <button type="button" className="vl-place-btn" onClick={onRefreshWeather}>{weather?.city || 'Đang định vị...'}</button>
      </div>
      <div className="vl-temp-col">
        <div className="vl-temp-now">{weather?Math.round(weather.tempC)+'°':'—°'}</div>
        <div className="vl-temp-range"><span>{weather?.condition || (weatherLoading?'Đang tải…':'Chưa có dữ liệu')}</span><span>{weather?new Date(weather.checkedAt).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'}):''}</span></div>
      </div>
    </div>
  </section>;
};
