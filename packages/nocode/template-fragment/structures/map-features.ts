export type MapStyleRule = { value: string; color: string; shape?: 'circle' | 'square' | 'triangle' };
export type MapConfiguration = {
  geometryField: string; labelField?: string; categoryField?: string; statusField?: string; groupField?: string;
  styleUrl?: string; categories?: readonly MapStyleRule[]; statuses?: readonly MapStyleRule[]; clusterThreshold?: number;
};
type Position = number[];
type Geometry = {type: string; coordinates: unknown};
export type MapFeature = {type:'Feature';id:string;geometry:Geometry;properties:{rowId:string;label:string;group:string;color:string;shape:string}};
const object = (value: unknown): Record<string,unknown> => value && typeof value==='object' && !Array.isArray(value) ? value as Record<string,unknown> : {};
function position(value: unknown): Position {
 if(!Array.isArray(value)||value.length<2||value.length>3||value.some(n=>typeof n!=='number'||!Number.isFinite(n))||Math.abs(value[0])>180||Math.abs(value[1])>90)throw Error('Invalid geographic coordinates');
 return value;
}
function positions(value:unknown,min:number): Position[]{if(!Array.isArray(value)||value.length<min)throw Error('Incomplete geometry');return value.map(position);}
function polygon(value:unknown):Position[][]{
 if(!Array.isArray(value)||!value.length)throw Error('Empty polygon');
 return value.map(r=>{const ring=positions(r,4);if(ring[0].length!==ring.at(-1)!.length||ring[0].some((v,i)=>v!==ring.at(-1)![i]))throw Error('Unclosed polygon');return ring;});
}
function geometries(value:unknown,depth=0):Geometry[]{
 if(depth>64)throw Error('Geometry nesting exceeds limit');
 const g=object(value);
 if(g.type==='Feature')return geometries(g.geometry,depth+1);
 if(g.type==='FeatureCollection'||g.type==='GeometryCollection'){
  const items=g.type==='FeatureCollection'?g.features:g.geometries;if(!Array.isArray(items))throw Error('Invalid collection');
  return items.flatMap(item=>geometries(item,depth+1));
 }
 const c=g.coordinates;
 switch(g.type){
  case 'Point':return[{type:'Point',coordinates:position(c)}];
  case 'MultiPoint':return positions(c,1).map(p=>({type:'Point',coordinates:p}));
  case 'LineString':return[{type:'LineString',coordinates:positions(c,2)}];
  case 'MultiLineString':if(!Array.isArray(c)||!c.length)throw Error('Empty multiline');return[{type:'MultiLineString',coordinates:c.map(v=>positions(v,2))}];
  case 'Polygon':return[{type:'Polygon',coordinates:polygon(c)}];
  case 'MultiPolygon':if(!Array.isArray(c)||!c.length)throw Error('Empty multipolygon');return[{type:'MultiPolygon',coordinates:c.map(polygon)}];
  default:throw Error('Unsupported GeoJSON geometry');
 }
}
const string=(value:unknown)=>typeof value==='string'||typeof value==='number'?String(value):String(object(value).id??'');
const colour=(value:unknown)=>typeof value==='string'&&/^#[0-9a-f]{6}$/iu.test(value)?value:undefined;
const shape=(value:unknown)=>['circle','square','triangle'].includes(String(value))?String(value):undefined;
export function mapBounds(features:readonly MapFeature[]):[[number,number],[number,number]]|null{
 const longitudes:number[]=[];let south=90,north=-90;
 const visit=(value:unknown)=>{if(!Array.isArray(value))return;if(typeof value[0]==='number'){longitudes.push((value[0]+360)%360);south=Math.min(south,value[1]);north=Math.max(north,value[1]);}else value.forEach(visit);};
 for(const f of features)visit(f.geometry.coordinates);if(!longitudes.length)return null;
 longitudes.sort((a,b)=>a-b);let gap=-1,index=0;
 for(let i=0;i<longitudes.length;i++){const next=i+1===longitudes.length?longitudes[0]+360:longitudes[i+1];if(next-longitudes[i]>gap){gap=next-longitudes[i];index=(i+1)%longitudes.length;}}
 let west=longitudes[index],east=west+360-gap;if(west>180){west-=360;east-=360;}
 return[[west,south],[east,north]];
}
/** Only authorized target rows may supply aliases; duplicate primary labels are ambiguous. */
export function mapGroupAliases(records:readonly Record<string,unknown>[],primaryField:string|undefined):ReadonlyMap<string,string>{
 const aliases=new Map<string,string>(),labels=new Map<string,Set<string>>();
 for(const row of records){const id=string(row.id);if(!id)continue;aliases.set(id,id);if(!primaryField)continue;
  const label=string(row[primaryField]);if(!label)continue;const ids=labels.get(label)??new Set<string>();ids.add(id);labels.set(label,ids);
 }
 for(const [label,ids]of labels)if(ids.size===1&&!aliases.has(label))aliases.set(label,[...ids][0]);
 return aliases;
}
export function mappedGeoJSON(records:readonly Record<string,unknown>[],config:MapConfiguration,readableFields:readonly string[],hiddenGroups:readonly string[]=[],groupAliases:ReadonlyMap<string,string>=new Map()){
 const readable=new Set(readableFields),hidden=new Set(hiddenGroups.map(group=>groupAliases.get(group)??group)),features:MapFeature[]=[],groups=new Set<string>();let invalid=0;
 const read=(row:Record<string,unknown>,field:string|undefined)=>field&&readable.has(field)?string(row[field]):'';
 if(!config?.geometryField||!readable.has(config.geometryField))return{features,groups:[],invalid:0,denied:true,bounds:null,cluster:false};
 for(const row of records){
  const rawGroup=read(row,config.groupField),group=rawGroup?(groupAliases.get(rawGroup)??rawGroup):'';if(group)groups.add(group);if(hidden.has(group))continue;
  try{
   const raw=row[config.geometryField];if(raw===undefined||raw===null||raw==='')continue;
   const geo=geometries(typeof raw==='string'?JSON.parse(raw):raw);
   const category=config.categories?.find(rule=>rule.value===read(row,config.categoryField));
   const status=config.statuses?.find(rule=>rule.value===read(row,config.statusField));
   for(const [index,geometry]of geo.entries())features.push({type:'Feature',id:`${string(row.id)}:${index}`,geometry,properties:{rowId:string(row.id),label:read(row,config.labelField),group,color:colour(status?.color)??colour(category?.color)??'#64748b',shape:shape(status?.shape)??shape(category?.shape)??'circle'}});
  }catch{invalid++;}
 }
 const threshold=config.clusterThreshold??50000;
 return{features,groups:[...groups],invalid,denied:false,bounds:mapBounds(features),cluster:features.filter(f=>f.geometry.type==='Point').length>(Number.isInteger(threshold)&&threshold>=0?threshold:50000)};
}
/** A local alpha-mask image, no icon/font/CDN requests. */
export function markerImage(kind:'circle'|'square'|'triangle',size=24){
 const data=new Uint8Array(size*size*4);
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  const nx=(x+.5)/size*2-1,ny=(y+.5)/size*2-1;
  const inside=kind==='circle'?nx*nx+ny*ny<=.72:kind==='square'?Math.abs(nx)<=.8&&Math.abs(ny)<=.8:ny>=-.85&&ny<=.85&&Math.abs(nx)<=(ny+.85)/2;
  const i=(y*size+x)*4;data[i]=255;data[i+1]=255;data[i+2]=255;data[i+3]=inside?255:0;
 }
 return{width:size,height:size,data};
}
/** Filters inspect only explicitly readable mapped fields, never serialized geometry or hidden columns. */
export function filterMapRecords<T extends Record<string,unknown>>(records:readonly T[],config:MapConfiguration,readableFields:readonly string[],filters:{search?:string;category?:string;status?:string;values?:Readonly<Record<string,string>>;labelOf?:(field:string,raw:string)=>string}={}){
 const values=Object.entries(filters.values??{}).filter(([field,value])=>field&&value);
 // A relation column holds an id on one row and its identity string on another (seeded rows
 // and form-written rows spell it differently), so a dropdown compares what the reader sees.
 const shown=(row:T,field:string)=>{const raw=read(row,field);return filters.labelOf?filters.labelOf(field,raw)||raw:raw;};
 const readable=new Set(readableFields);
 const read=(row:T,field?:string)=>field&&readable.has(field)?string(row[field]):'';
 const search=(filters.search??'').trim().toLocaleLowerCase();
 return records.filter(row=>(!search||[config.labelField,config.categoryField,config.statusField].some(field=>read(row,field).toLocaleLowerCase().includes(search)))
  &&(!filters.category||read(row,config.categoryField)===filters.category)&&(!filters.status||read(row,config.statusField)===filters.status)
  &&values.every(([field,value])=>shown(row,field)===value));
}
export function mapFilterValues(records:readonly Record<string,unknown>[],field:string|undefined,readableFields:readonly string[]):string[]{
 return field&&readableFields.includes(field)?[...new Set(records.map(row=>string(row[field])).filter(Boolean))].sort():[];
}
