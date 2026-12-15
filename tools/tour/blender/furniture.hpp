// Very short-range occlusion for the furnished floor, including chair feet
// and the undersides of cabinets. A 10 mm sample grid keeps detail which
// would disappear in the downsampled UV atlas. Exclude all moving geometry.
static int furnitureShading(string path,string output,int threads){
    const auto start=chrono::steady_clock::now();
    omp_set_num_threads(threads);
    constexpr int size=1536;
    Shadows furniture(readFile<V>(path+"/occluders.bin"),52,.49f,threads);
    vector<float> shade(size*size);
    #pragma omp parallel for schedule(dynamic,8)
    for(int y=0;y<size;y++)for(int x=0;x<size;x++){
        const int index=y*size+x;
        // Blender F2, slightly above the high points of the rugs.
        V p={(x+.5f)*15.f/size-.40f,(y+.5f)*15.f/size-2.35f,6.5125f};
        if(p.x<0.f||p.x>14.2f||p.y>11.8f)continue;
        if(p.x>9.42f&&p.y>6.30f&&(p.x>11.f||p.y<10.3f))continue;
        shade[index]=furniture.occlusion(p,{0,0,1},index);
    }
    // Preserve the narrow dark footprint of legs. Smooth low values more
    // strongly, so the outer penumbra survives 8-bit quantisation cleanly.
    vector<Byte> pixels(size*size);
    for(int y=0;y<size;y++)for(int x=0;x<size;x++){
        const int k=y*size+x;
        float sum=0.f,total=0.f;
        for(int j=max(y-1,0);j<=min(y+1,size-1);j++)for(int i=max(x-1,0);i<=min(x+1,size-1);i++){
            float weight=(i==x?2.f:1.f)*(j==y?2.f:1.f);
            sum+=weight*shade[j*size+i];total+=weight;
        }
        const float avg=sum/total;
        const float value=avg+.54f*max(0.f,shade[k]-avg);
        pixels[k]=Byte(clamp(value*255.f+.5f,0.f,255.f));
    }
    ofstream dest(output,ios::binary);
    if(!dest.write(reinterpret_cast<const char*>(pixels.data()),pixels.size()))throw runtime_error("Floor map write failed");
    cout<<"Furniture "<<pixels.size()<<" samples in "<<chrono::duration<double>(chrono::steady_clock::now()-start).count()<<"s"<<endl;
    return 0;
}
