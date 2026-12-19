import {useState,useRef,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {Sun,LocateFixed,MapPin,House,Building2,Trees,Check,ArrowRight,SlidersHorizontal} from 'lucide-react'
import '@fontsource-variable/manrope'
import './style.css'
import {demo,plan,message,type S,type Point} from './services/api'
const spots=[{id:'roof',name:'Rooftop',type:'rooftop',icon:House},{id:'balcony',name:'Balcony',type:'balcony',icon:Building2},{id:'yard',name:'Courtyard',type:'courtyard',icon:Trees}] as const
const cities:Record<string,number[]>={Bhubaneswar:[20.2961,85.8245],Delhi:[28.6139,77.209],Kolkata:[22.5726,88.3639],Mumbai:[19.076,72.8777],Bengaluru:[12.9716,77.5946],Chandigarh:[30.7333,76.7794]}
function App(){
const [city,citySet]=useState('Bhubaneswar'),[coords,setCoords]=useState(cities.Bhubaneswar.map(String))
const [ids,select]=useState(['roof','balcony']),[heights,setHeight]=useState<Record<string,string>>({roof:'12',balcony:'4',yard:'1'})
const [result,show]=useState<S['AnalysisResult']>(),[busy,status]=useState(''),[error,fail]=useState('')
const active=useRef<AbortController|null>(null)
const location:Point={latitude:Number(coords[0]),longitude:Number(coords[1])}
const valid=coords.every((c,i)=>c.trim()&&Math.abs(Number(c))<=(i?180:90))
function reset(){active.current?.abort();show(undefined);fail('');status('')}
function move(name:string,p:string[]){reset();citySet(name);setCoords(p)}
function locate(){
 reset()
 if(!navigator.geolocation)return fail('Location unavailable. Select a city or enter coordinates.')
 const c=active.current=new AbortController()
 status('Locating…')
 navigator.geolocation.getCurrentPosition(p=>{if(!c.signal.aborted)move('',[p.coords.latitude,p.coords.longitude].map(n=>n.toFixed(6)))},()=>{if(!c.signal.aborted){status('');fail('Location unavailable. Select a city or enter coordinates.')}},{timeout:10000})
}
const chosen=spots.filter(s=>ids.includes(s.id))
async function run(){
 reset()
 const c=active.current=new AbortController()
 status('Checking sunlight and weather…')
 try{
 const data=await plan({location,forecast_hours:24,spots:chosen.map(s=>({spot_id:s.id,name:s.name,type:s.type,location,observer_height_m:Number(heights[s.id]),geometry_assumptions:['User-configured height above ground']}))},c.signal,t=>{if(!c.signal.aborted)status(t)})
 if(!data?.recommendation||!data.weather?.hours||!data.spots?.length)throw Error('Incomplete forecast. Try again.')
 if(!c.signal.aborted)show(data)
 }catch(e){if(!c.signal.aborted)fail(message(e))}finally{if(!c.signal.aborted)status('')}
}
useEffect(()=>{if(result)document.querySelector('h1')?.focus()},[result])
return <><header><div className="wrap flex items-center justify-between"><b className="logo"><Sun/>DhoopDry</b><span>Drying planner</span></div></header>
<main className="wrap">{demo&&<p role="alert">Synthetic development example · Fixed rooftop and balcony results, unrelated to your inputs</p>}
<section className="hero"><div><small>{result?'Best drying window':'Laundry planner'}</small>
<h1 tabIndex={-1}>{result?chosen.find(s=>s.id===result.recommendation.spot_id)?.name||result.recommendation.spot_id:<>Find your best<br/>drying window.</>}</h1>
{result?<><h2>{date(result.recommendation.window_start)} – {date(result.recommendation.window_end)}</h2><p>{result.recommendation.explanation}</p></>:<p>Compare sunlight, wind and rain across your drying spots for the next 24 hours.</p>}</div></section>
{result?<section className="panel"><p>{result.uncertainty.explanation}</p><button onClick={reset}>Edit location or spots</button></section>:
<form className="panel" onSubmit={e=>{e.preventDefault();run()}}>
<div className="columns"><section><h2><MapPin/>Your location</h2>
<div className="flex gap-2"><select aria-label="Location" value={city} onChange={e=>move(e.target.value,cities[e.target.value]?.map(String)||coords)}>{Object.keys(cities).map(k=><option key={k}>{k}</option>)}<option value="">Coordinates</option></select><button type="button" onClick={locate}><LocateFixed/>Locate me</button></div>
{city?<p>Using the city centre. For a precise location, select Coordinates or use Locate me.</p>:<div className="flex gap-2">{['Latitude','Longitude'].map((n,i)=><label key={n}>{n}<input type="number" required step="any" min={i?-180:-90} max={i?180:90} value={coords[i]} onChange={e=>move('',coords.map((v,j)=>i===j?e.target.value:v))}/></label>)}</div>}
</section><section><h2><House/>Drying spots</h2><div className="flex gap-2">{spots.map(s=><button type="button" className="spot" key={s.id} aria-pressed={ids.includes(s.id)} onClick={()=>{reset();select(ids.includes(s.id)?ids.filter(i=>i!==s.id):[...ids,s.id])}}><s.icon/>{s.name}{ids.includes(s.id)&&<Check size={14}/>}</button>)}</div>
<details><summary><SlidersHorizontal size={16}/>Spot heights above ground (m)</summary><div className="flex gap-2">{chosen.map(s=><label key={s.id}>{s.name}<input type="number" min="0" step="any" required value={heights[s.id]} onChange={e=>{reset();setHeight({...heights,[s.id]:e.target.value})}}/></label>)}</div></details></section></div>
{error&&<p role="alert">{error}</p>}
<div className="actions">{busy?<><span role="status">{busy}</span><button type="button" onClick={reset}>Cancel</button></>:<><p>{ids.length?ids.length+' selected · Check the default heights before planning.':'Select a drying spot.'}</p><button disabled={!ids.length||!valid||chosen.some(s=>!heights[s.id])} className="primary">Find drying window <ArrowRight/></button></>}</div></form>}
</main></>}
export const date=(v:string)=>new Date(v).toLocaleString('en-GB',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',timeZoneName:'short'})
createRoot(document.getElementById('root')!).render(<App/>)

