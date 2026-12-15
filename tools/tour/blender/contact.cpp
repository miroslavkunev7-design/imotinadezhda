// Static contact shadows for the browser model. Build-time only.
// Geometry and distances are in metres, Blender Z is up.
// Embree 4 (libembree-dev) and C++17, see contact.py for file layout.
#include <embree4/rtcore.h>
#include <algorithm>
#include <array>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <iostream>
#include <stdexcept>
#include <string>
#include <vector>
#include <omp.h>
using namespace std;

using Byte=unsigned char;
struct V {
    float x,y,z;
    V operator+(const V& b) const {return {x+b.x,y+b.y,z+b.z};}
    V operator-(const V& b) const {return {x-b.x,y-b.y,z-b.z};}
    V operator*(float f) const {return {x*f,y*f,z*f};}
};
float dot(const V& a,const V& b) {return a.x*b.x+a.y*b.y+a.z*b.z;}
V cross(const V& a,const V& b) {return {a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x};}
V normalized(V a) {return a*(1.f/sqrtf(max(1.e-24f,dot(a,a))));}
struct UV {
    float u,v;
    UV operator-(const UV& q) const {return {u-q.u,v-q.v};}
    UV operator*(float s) const {return {u*s,v*s};}
};
float det(UV a,UV b) {return a.u*b.v-b.u*a.v;}
struct Surface {V p,n;};

template<class T> vector<T> readFile(const string& path) {
    ifstream f(path,ios::binary|ios::ate);
    if(!f)throw runtime_error("Missing mesh "+path);
    size_t bytes=f.tellg();
    if(bytes%sizeof(T))throw runtime_error("Bad mesh "+path);
    vector<T> a(bytes/sizeof(T));
    f.seekg(0);
    if(!f.read(reinterpret_cast<char*>(a.data()),bytes))throw runtime_error("Truncated "+path);
    return a;
}
template<class T> void save(const string& path,const vector<T>& data) {
    ofstream out(path,ios::binary);
    if(!out.write(reinterpret_cast<const char*>(data.data()),data.size()*sizeof(T)))throw runtime_error("Could not save "+path);
}
unsigned scramble(unsigned x) {
    x^=x>>16; x*=0x7feb352du; x^=x>>15; x*=0x846ca68bu; x^=x>>16;
    return x;
}

struct Shadows {
    RTCDevice device;
    RTCScene scene;
    vector<V> samples;
    float radius;
    Shadows(const vector<V>& positions,int count,float reach,int threads):radius(reach) {
        const auto opt="threads="+to_string(threads);
        device=rtcNewDevice(opt.c_str());
        if(!device)throw runtime_error("Embree initialization failed");
        scene=rtcNewScene(device);
        RTCGeometry geom=rtcNewGeometry(device,RTC_GEOMETRY_TYPE_TRIANGLE);
        static_assert(sizeof(V)==12);
        const size_t size=positions.size();
        V* v=(V*)rtcSetNewGeometryBuffer(geom,RTC_BUFFER_TYPE_VERTEX,0,RTC_FORMAT_FLOAT3,12,size);
        copy(positions.begin(),positions.end(),v);
        unsigned* ids=(unsigned*)rtcSetNewGeometryBuffer(geom,RTC_BUFFER_TYPE_INDEX,0,RTC_FORMAT_UINT3,12,size/3);
        for(unsigned i=0;i<size;i++)ids[i]=i;
        rtcCommitGeometry(geom);
        rtcAttachGeometry(scene,geom);
        rtcReleaseGeometry(geom);
        rtcCommitScene(scene);
        if(rtcGetDeviceError(device)!=RTC_ERROR_NONE)throw runtime_error("Embree scene error");
        // Cosine-weighted hemisphere, golden angle sequence per pixel.
        for(int i=0;i<count;i++){
            const float t=(i+.5f)/count, phi=i*2.39996323f;
            samples.push_back({sqrtf(t)*cosf(phi),sqrtf(t)*sinf(phi),sqrtf(1-t)});
        }
    }
    ~Shadows(){rtcReleaseScene(scene);rtcReleaseDevice(device);}
    // Measure visibility, with a continuous falloff towards distant walls.
    // The light transport itself comes from Cycles. This is only the short
    // range term lost when a denoised texture is reduced for a mobile GPU.
    float occlusion(const V& p,V n,unsigned salt) const {
        if(dot(n,n)<.01f)return 0.f;
        V a=normalized(cross(n,fabsf(n.z)<.94f?V{0,0,1}:V{0,1,0}));
        V b=cross(n,a);
        float angle=(scramble(salt)&65535u)*(.000095873799f);
        V s=a*cosf(angle)+b*sinf(angle),t=b*cosf(angle)-a*sinf(angle);
        V origin=p+n*.0024f;
        RTCRayHit hit{};
        hit.ray.org_x=origin.x;hit.ray.org_y=origin.y;hit.ray.org_z=origin.z;
        hit.ray.mask=0xffffffff;
        hit.ray.tnear=.0012f;
        float sum=0.f;
        for(auto d:samples) {
            V dir=s*d.x+t*d.y+n*d.z;
            hit.ray.dir_x=dir.x;hit.ray.dir_y=dir.y;hit.ray.dir_z=dir.z;
            hit.ray.tfar=radius;
            hit.hit.geomID=RTC_INVALID_GEOMETRY_ID;
            rtcIntersect1(scene,&hit);
            if(hit.hit.geomID!=RTC_INVALID_GEOMETRY_ID) {
                const float f=1-hit.ray.tfar/radius;
                sum+=f*f;
            }
        }
        return sum/samples.size();
    }
};

#include "ground.hpp"
#include "furniture.hpp"

int main(int argc,char** argv){
    if(argc==5 && string(argv[1])=="furniture")return furnitureShading(argv[2],argv[3],max(1,stoi(argv[4])));
    if(argc==5 && string(argv[1])=="ground")return groundShading(argv[2],argv[3],max(1,stoi(argv[4])));
    if(argc!=7){
        cerr<<"contact <path> <mapsize> <samples> <radius> <stride> <threads>\n";
        return 2;
    }
    const auto start=chrono::steady_clock::now();
    const string base=string(argv[1])+"/";
    const int size=stoi(argv[2]), samples=stoi(argv[3]), step=stoi(argv[5]), threads=stoi(argv[6]);
    if(size<1||samples<4||threads<1||step<1||size%step)throw runtime_error("Bad contact settings");
    const int dim=size/step;
    const auto positions=readFile<V>(base+"pos.bin");
    const auto normals=readFile<V>(base+"norm.bin");
    const auto face=readFile<V>(base+"face.bin");
    const auto tex=readFile<UV>(base+"uv2.bin");
    const auto include=readFile<Byte>(base+"contact-target.u8");
    const size_t triangles=face.size();
    if(!triangles||positions.size()!=triangles*3||normals.size()!=positions.size()||
       tex.size()!=positions.size()||include.size()!=triangles)throw runtime_error("Mesh size mismatch");
    omp_set_num_threads(threads);
    Shadows scene(readFile<V>(base+"occluders.bin"),samples,stof(argv[4]),threads);
    vector<Surface> point(size_t(dim)*dim);
    for(size_t i=0;i<triangles;i++){
        size_t k=i*3;
        if(!include[i]||tex[k].u<0)continue;
        UV a=tex[k]*dim,b=tex[k+1]*dim,c=tex[k+2]*dim;
        float area=det(b-a,c-a);
        if(fabsf(area)<1.e-8f)continue;
        int x0=max(0,int(floorf(min({a.u,b.u,c.u}))));
        int y0=max(0,int(floorf(min({a.v,b.v,c.v}))));
        int x1=min(dim-1,int(max({a.u,b.u,c.u})));
        int y1=min(dim-1,int(max({a.v,b.v,c.v})));
        for(int y=y0;y<=y1;y++)for(int x=x0;x<=x1;x++){
            UV p={x+.5f,y+.5f};
            float v=det(p-a,c-a)/area,w=det(b-a,p-a)/area,u=1.f-v-w;
            if(min({u,v,w})<-.00001f)continue;
            point[y*dim+x]={positions[k]*u+positions[k+1]*v+positions[k+2]*w,face[i]};
        }
    }
    const int cells=dim*dim;
    vector<float> occ(cells,-1);
    long long covered=0;
    #pragma omp parallel for schedule(dynamic,256) reduction(+:covered)
    for(int i=0;i<cells;i++){
        auto v=point[i];
        if(dot(v.n,v.n)<.95f)continue;
        occ[i]=scene.occlusion(v.p,v.n,i);
        ++covered;
    }
    cout<<covered<<" lightmap samples in "<<chrono::duration<double>(chrono::steady_clock::now()-start).count()<<"s"<<endl;
    // Edge-aware reconstruction, then extend the margin just far enough for
    // bilinear samples. Never transfer a contact through a wall or over a UV seam.
    vector<float> filtered(cells,-1);
    #pragma omp parallel for schedule(static)
    for(int i=0;i<cells;i++){
        if(occ[i]<0)continue;
        int x=i%dim,y=i/dim;
        float value=occ[i]*4.f,total=4.f;
        for(int j=max(y-1,0);j<=min(y+1,dim-1);j++)for(int k=max(x-1,0);k<=min(x+1,dim-1);k++){
            int t=j*dim+k;
            if(t==i||occ[t]<0||dot(point[t].n,point[i].n)<.96f)continue;
            if(dot(point[t].p-point[i].p,point[t].p-point[i].p)>.0324f)continue;
            float w=(j==y||k==x?1.6f:1.f)/(1.f+20.f*fabsf(occ[t]-occ[i]));
            value+=w*occ[t];total+=w;
        }
        filtered[i]=value/total;
    }
    for(int r=0;r<(step==1?4:2);r++){
        #pragma omp parallel for schedule(static)
        for(int i=0;i<cells;i++){
            if(filtered[i]>=0){occ[i]=filtered[i];continue;}
            int x=i%dim,y=i/dim;
            float v=0,w=0;
            for(int j=max(y-1,0);j<=min(y+1,dim-1);j++)for(int k=max(x-1,0);k<=min(x+1,dim-1);k++){
                float s=filtered[j*dim+k];
                if(s>=0){v+=s;w++;}
            }
            occ[i]=(w?v/w:-1.f);
        }
        swap(filtered,occ);
    }
    vector<Byte> map(size_t(size)*size);
    #pragma omp parallel for schedule(static)
    for(int y=0;y<size;y++)for(int x=0;x<size;x++){
        float sx=(x+.5f)/step-.5f, sy=(y+.5f)/step-.5f;
        int i=int(floorf(sx)),j=int(floorf(sy));
        float a=sx-i,b=sy-j;
        auto at=[&](int u,int v){return max(0.f,filtered[clamp(v,0,dim-1)*dim+clamp(u,0,dim-1)]);};
        float value=(at(i,j)*(1-a)+at(i+1,j)*a)*(1-b)+(at(i,j+1)*(1-a)+at(i+1,j+1)*a)*b;
        map[y*size+x]=Byte(clamp(value*255+.5f,0.f,255.f));
    }
    save(base+"contact.u8",map);
    vector<float> vertices(positions.size());
    #pragma omp parallel for schedule(dynamic,128)
    for(size_t k=0;k<positions.size();k++){
        if(!include[k/3])continue;
        V real=normalized(normals[k]),fn=face[k/3];
        V p=positions[k]*.989f+(positions[k/3*3]+positions[k/3*3+1]+positions[k/3*3+2])*(.011f/3);
        vertices[k]=scene.occlusion(p+fn*.0005f,real,k);
    }
    save(base+"contact-vertices.f32",vertices);
    cout<<"Total "<<chrono::duration<double>(chrono::steady_clock::now()-start).count()<<"s"<<endl;
}
