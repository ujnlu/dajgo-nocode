import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync,strToU8} from 'fflate';
import {parseGeographicFile} from '../packages/shared/ProviderAdapters/local-sqlite/server/manus-domain/geo-import.ts';
const kml=`<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Folder><Placemark><name>FU 0041</name><description><![CDATA[Estado NA]]></description><ExtendedData><Data name="CPFL_NUM_OPERATIVO"><value>000041</value></Data></ExtendedData><Point><coordinates>-48.4732,-20.9491,0</coordinates></Point></Placemark><Placemark><name>RT Praça</name><Point><coordinates>-47.7,-21.8</coordinates></Point></Placemark></Folder></Document></kml>`;
test('parses nested KML placemarks, metadata and geographic coordinates',()=>{const r=parseGeographicFile(Buffer.from(kml),'map.kml');assert.equal(r.features.length,2);assert.deepEqual(r.features[0].geometry.coordinates,[-48.4732,-20.9491,0]);assert.equal(r.features[0].properties.CPFL_NUM_OPERATIVO,'000041');assert.equal(r.features[0].properties.name,'FU 0041');});
test('detects ZIP bytes despite wrong extension and imports every contained KML',()=>{const data=zipSync({'doc.kml':strToU8(kml),'nested/extra.KML':strToU8(kml.replace('FU 0041','FA 0008')),'icon.png':new Uint8Array([1,2,3])});const r=parseGeographicFile(data,'renamed.txt');assert.equal(r.extension,'kmz');assert.equal(r.features.length,4);});
test('preserves line, polygon and prefixed namespace geometry across another domain',()=>{const xml='<g:kml xmlns:g="http://www.opengis.net/kml/2.2"><g:Document><g:Placemark><g:name>Creek survey</g:name><g:LineString><g:coordinates>10,20 11,21 12,22</g:coordinates></g:LineString></g:Placemark><g:Placemark><g:name>Survey area</g:name><g:Polygon><g:outerBoundaryIs><g:LinearRing><g:coordinates>10,20 11,20 11,21 10,20</g:coordinates></g:LinearRing></g:outerBoundaryIs></g:Polygon></g:Placemark></g:Document></g:kml>';const r=parseGeographicFile(Buffer.from(xml),'survey.xml');assert.equal(r.features[0].geometry.type,'LineString');assert.equal(r.features[1].geometry.type,'Polygon');});
test('refuses malformed XML, external entities, non-KML and invalid coordinates atomically',()=>{for(const xml of ['<kml><Placemark></kml>','<!DOCTYPE kml [<!ENTITY x SYSTEM "file:///etc/passwd">]><kml/>','<invoice><name>Item</name></invoice>',kml.replace('-48.4732,-20.9491','-198,92')])assert.throws(()=>parseGeographicFile(Buffer.from(xml),'broken.kml'));});
test('limits decompression and feature count before materializing an oversized map',()=>{const zipped=zipSync({'doc.kml':strToU8(kml.repeat(20))});assert.throws(()=>parseGeographicFile(zipped,'large.kmz',{maxExpandedBytes:1000}));assert.throws(()=>parseGeographicFile(Buffer.from(kml),'map.kml',{maxFeatures:1}));});

test('refuses an entire mixed document when a placemark has unsupported geometry',()=>{
 const point='<Placemark><name>Supported</name><Point><coordinates>10,20</coordinates></Point></Placemark>';
 for(const shape of ['<Model><Location><longitude>11</longitude><latitude>21</latitude></Location></Model>','<gx:Track><gx:coord>11 21 0</gx:coord></gx:Track>','<LinearRing><coordinates>10,20 11,20 11,21 10,20</coordinates></LinearRing>']){
  const xml='<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document>'+point+'<Placemark>'+shape+'</Placemark></Document></kml>';
  assert.throws(()=>parseGeographicFile(Buffer.from(xml),'mixed.kml'),/geometria não suportada/i);
 }
});
test('unsupported geometry inside a MultiGeometry is not silently dropped',()=>{
 const xml='<kml><Placemark><MultiGeometry><Point><coordinates>10,20</coordinates></Point><Model><Location><longitude>11</longitude><latitude>21</latitude></Location></Model></MultiGeometry></Placemark></kml>';
 assert.throws(()=>parseGeographicFile(Buffer.from(xml),'mixed-group.kml'),/geometria não suportada/i);
});
test('folder and annotation-only placemarks are allowed beside geographic records',()=>{
 const xml='<kml><Document><Folder><name>Notes</name><Placemark><name>Survey annotation</name><description>No mapped location yet</description></Placemark></Folder><Placemark><Point><coordinates>10,20</coordinates></Point></Placemark></Document></kml>';
 assert.equal(parseGeographicFile(Buffer.from(xml),'annotations.kml').features.length,1);
 assert.throws(()=>parseGeographicFile(Buffer.from('<kml><Folder><Placemark><name>Only a note</name></Placemark></Folder></kml>'),'notes.kml'),/Nenhum elemento geográfico/);
});
test('coordinates reject JavaScript numeric radices and preserve decimal and scientific notation',()=>{
 const wrap=coordinates=>Buffer.from('<kml><Placemark><Point><coordinates>'+coordinates+'</coordinates></Point></Placemark></kml>');
 for(const value of ['0x10,20','10,0b10','0o12,20','10,20,0x1'])assert.throws(()=>parseGeographicFile(wrap(value),'radix.kml'),/decimal/i);
 for(const [value,expected] of [['+1.25e1,-2.5E+1,-3e-2',[12.5,-25,-.03]],['.5,-.25,+4.',[.5,-.25,4]],['0010,0020',[10,20]]])assert.deepEqual(parseGeographicFile(wrap(value),'decimal.kml').features[0].geometry.coordinates,expected);
});
test('supported nested MultiGeometry remains available after unsupported-child rejection',()=>{
 const xml='<kml><Placemark><MultiGeometry id="survey"><Point><coordinates>+10,-20</coordinates></Point><MultiGeometry><LineString><coordinates>10,20 11,21</coordinates></LineString></MultiGeometry></MultiGeometry></Placemark></kml>';
 const group=parseGeographicFile(Buffer.from(xml),'group.kml').features[0].geometry;
 assert.equal(group.type,'GeometryCollection');assert.equal(group.geometries.length,2);assert.equal(group.geometries[1].geometries[0].type,'LineString');
});
