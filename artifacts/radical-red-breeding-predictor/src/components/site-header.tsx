import { useLocation, Link } from 'wouter';
import { AlertCircle, Check, FileUp, LoaderCircle } from 'lucide-react';
import { isSupportedSave, useLoadedSave } from '@/contexts/save-context';
import { detectScaledSpeciesState } from '@/lib/scaled-species';
import OfflineSpriteCacheButton from '@/components/offline-sprite-cache-button';
const tabs = [{href:'/',label:'Breeding'},{href:'/held-items',label:'Held Items'},{href:'/mansion-shards',label:'Mansion Shards'},{href:'/scaled-test',label:'Scaled Research'}];
export default function SiteHeader() {
 const [location] = useLocation();
 const {save,uploading,uploadError,openSavePicker,clearSavedSave,confirmGameVersion}=useLoadedSave();
 const flags=save?.analysis.flags,supported=isSupportedSave(save);
 const state=detectScaledSpeciesState(Boolean(flags?.scaledSpeciesRandomizer),save?.analysis.scaledSpeciesEventFlags);
 const runLabel=!save?'No save loaded':flags?.scaledSpeciesRandomizer?'Scaled Species · research mode':!flags?.speciesRandomizer?'Species randomizer off':save.versionConfirmed?'RR 4.1 profile ready':'Confirm RR 4.1 profile';
 return <header className="rr-header"><div className="rr-header-inner">
  <Link href="/" className="rr-brand" aria-label="Radical Red Egg Map home"><span className="rr-brand-mark">RR</span><span className="rr-brand-copy"><strong>EGG MAP</strong><small>Radical Red 4.1</small></span></Link>
  <nav className="rr-nav" aria-label="Main navigation">{tabs.map(tab=><Link key={tab.href} href={tab.href} className={`rr-nav-link${location===tab.href?' is-active':''}`} aria-current={location===tab.href?'page':undefined}>{tab.label}</Link>)}</nav>
  <div className="rr-save-control"><div className={`rr-save-state${supported?' is-ready':''}`}><span className="rr-save-state-icon" aria-hidden="true">{uploading?<LoaderCircle size={15} className="rr-spin"/>:save?(supported||state.status==='deterministic-pool'?<Check size={15}/>:<AlertCircle size={15}/>):<AlertCircle size={15}/>}</span><span>{uploading?'Reading save locally…':runLabel}</span></div>
   {save&&<div className="rr-save-details"><span>Trainer ID {save.analysis.trainerId>>>0}</span><span>{flags?.hardcore?'Hardcore':'Standard'} · {flags?.restricted?'Restricted':'Unrestricted'}</span><span>Species {flags?.speciesRandomizer?'on':'off'} · Scaled {flags?.scaledSpeciesRandomizer?'on':'off'}</span>{state.enabled&&<span>{state.checkpoint} · {state.pool?'pool '+state.pool.count:state.status==='special-nondeterministic'?"can't predict":'pool N/A'}</span>}<span>Abilities {flags?.abilityRandomizer?'randomized':'standard'} · Learnsets {flags?.learnsetRandomizer?'randomized':'standard'}</span></div>}
   <button className="rr-upload-button" type="button" onClick={openSavePicker} disabled={uploading}><FileUp size={16}/><span>{save?'Replace save':'Load save'}</span></button>{save&&<button className="rr-clear-save-button" type="button" onClick={clearSavedSave} aria-label="Clear locally saved save configuration" title="Clear locally saved save configuration">Clear</button>}<OfflineSpriteCacheButton/>
  </div></div>
  {uploadError&&<div className="rr-upload-error" role="alert"><AlertCircle size={16}/><span>{uploadError} {save?'Your previously loaded save is still active.':'No valid save is loaded.'}</span></div>}
  {save&&<div className="rr-save-information" role="status"><span>{save.fileName} · {(save.size/1024).toFixed(0)} KB · {save.analysis.detectedSaveLayout} · {save.analysis.sectorCount} sectors</span><label><input type="checkbox" checked={save.versionConfirmed} onChange={e=>confirmGameVersion(e.currentTarget.checked)}/>I confirm this is a Radical Red 4.1 save</label><span>{flags?.scaledSpeciesRandomizer?'Scaled Species detected · '+state.checkpoint+' · '+(state.pool?state.pool.count+' pool slots':state.status==='special-nondeterministic'?"can't predict":'pool not selected')+' · mapping NOT VERIFIED.':!flags?.speciesRandomizer?'Neither Scaled nor normal Species Randomizer is enabled.':!save.versionConfirmed?'Confirm the game version before using the supported normal Species Randomizer profile.':'Supported profile: normal Species Randomizer enabled, Scaled Species disabled.'}</span></div>}
 </header>;
}