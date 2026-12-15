// Static receiving plane for paths that extend beyond the room atlases.
// Linear channels: sun obscuration, ambient obscuration, tree-only coverage.
extern "C" size_t WebPEncodeRGB(const uint8_t*,int,int,int,float,uint8_t**);
extern "C" void WebPFree(void*);

static float distanceTo(RTCScene scene,V p,V dir,float reach){
    RTCRayHit hit{};
    hit.ray.org_x=p.x;hit.ray.org_y=p.y;hit.ray.org_z=p.z;
    hit.ray.dir_x=dir.x;hit.ray.dir_y=dir.y;hit.ray.dir_z=dir.z;
    hit.ray.mask=0xffffffff;
    hit.ray.tnear=.007f;
    hit.ray.tfar=reach;
    hit.hit.geomID=RTC_INVALID_GEOMETRY_ID;
    rtcIntersect1(scene,&hit);
    return hit.hit.geomID==RTC_INVALID_GEOMETRY_ID?reach:hit.ray.tfar;
}

static int groundShading(string path,string output,int threads){
    const auto start=chrono::steady_clock::now();
    const string base=path+"/";
    omp_set_num_threads(threads);
    constexpr int size=1536, taps=10;
    Shadows land(readFile<V>(base+"receivers.bin"),1,1,threads);
    Shadows district(readFile<V>(base+"occluders.bin"),24,2.4f,threads);
    Shadows trees(readFile<V>(base+"canopy.bin"),1,1,threads);
    const V sun=normalized({-.585f,-.650f,.486f}),up={0,0,1};
    const V axis=normalized(cross(sun,up)), vAxis=cross(axis,sun);
    vector<V> fields(size*size);
    #pragma omp parallel for schedule(dynamic,32)
    for(int y=0;y<size;y++)for(int x=0;x<size;x++){
        const int index=y*size+x;
        V p={(x+.5f)*64.f/size-25.f,(y+.5f)*64.f/size-28.f,4.f};
        float height=distanceTo(land.scene,p,{0,0,-1.f},6.f);
        if(height>5.f)continue;
        p.z+=.009f-height;
        float contact=district.occlusion(p,up,index);
        float sky=0,garden=0;
        const float phase=(scramble(index)&65535u)*(.000095873799f);
        for(int i=0;i<taps;i++){
            const float a=phase+i*2.39996323f;
            const float spread=.0135f*sqrtf((i+.5f)/taps);
            V dir=sun+(axis*cosf(a)+vAxis*sinf(a))*spread;
            const bool solid=distanceTo(district.scene,p,dir,85.f)<84.999f;
            const bool tree=distanceTo(trees.scene,p,dir,43.f)<42.999f;
            sky+=float(solid||tree)/taps;
            garden+=float(tree)/taps;
        }
        fields[index]={sky,contact,garden};
    }
    vector<Byte> rgb(size*size*3);
    for(int y=0;y<size;y++)for(int x=0;x<size;x++){
        V sum{};
        float total=0;
        for(int j=max(y-1,0);j<=min(y+1,size-1);j++)for(int i=max(x-1,0);i<=min(x+1,size-1);i++){
            const float w=float((i==x?2:1)*(j==y?2:1));
            sum=sum+fields[j*size+i]*w;
            total+=w;
        }
        int index=((size-1-y)*size+x)*3;
        for(float c : {sum.x,sum.y,sum.z})
            rgb[index++]=Byte(clamp(c*255.f/total+.5f,0.f,255.f));
    }
    uint8_t* result=nullptr;
    auto bytes=WebPEncodeRGB(rgb.data(),size,size,3*size,94.f,&result);
    if(!bytes)throw runtime_error("Ground map encoding failed");
    ofstream dest(output,ios::binary);
    if(!dest.write(reinterpret_cast<const char*>(result), bytes))throw runtime_error("Ground map write failed");
    WebPFree(result);
    cout<<"Ground "<<bytes<<" bytes in "<<chrono::duration<double>(chrono::steady_clock::now()-start).count()<<"s"<<endl;
    return 0;
}
