import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';

const mocks=vi.hoisted(()=>({api:vi.fn(),apiBlobUrl:vi.fn(),download:vi.fn(),fetchBlobUrl:vi.fn(),loadHonorImage:vi.fn(),renderHonorCanvas:vi.fn(),getHonorCanvasSize:vi.fn(()=>({width:2400,height:3000})),canvasToBlob:vi.fn(),downloadBlob:vi.fn()}));
vi.mock('../api',async(importOriginal)=>({...await importOriginal<typeof import('../api')>(),...mocks}));
vi.mock('../honor/canvas-renderer',()=>mocks);

const config={font:{family:'OpenSans'},colors:{primary:'#153f70',text:'#202020',accent:'#c99a32'},fields:{fullName:{x:.1,y:.3,w:.8,h:.1,fontSize:6,align:'center',color:'#202020'},awardTitle:{x:.1,y:.1,w:.8,h:.1,fontSize:5,align:'center',color:'#c99a32'}},signature:{enabled:false}};
const template={id:'template-1',name:'Máº«u tuyĂªn dÆ°Æ¡ng',type:'CERTIFICATE',layout:'PORTRAIT_4_5',status:'ACTIVE',hasBackground:false,config};
const student={mssv:'23211TT3834',fullName:'Sinh viĂªn kiá»ƒm thá»­',faculty:{id:'faculty-1',name:'Khoa CNTT'},firstSeenAt:'2026-01-01',mergedInto:null,attendanceCount:1,totalDrl:0};
const {HonorStudio}=await import('./HonorStudio');
const renderStudio=()=>render(<MemoryRouter><HonorStudio/></MemoryRouter>);

describe('HonorStudio',()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    vi.spyOn(HTMLCanvasElement.prototype,'getContext').mockImplementation(()=>null as never);
    mocks.api.mockImplementation(async(method:string,path:string,body:any)=>{
      if(method==='POST'&&path==='/admin/honor-templates')return{...template,...body,id:'created-template',hasBackground:false};
      if(path.startsWith('/admin/honor-templates'))return{items:[template,{...template,id:'draft-template',name:'Draft template',status:'DRAFT'}],total:2,page:1,limit:100};
      if(path.startsWith('/admin/honor-publications'))return{items:[],total:0,page:1,limit:100};
      if(path.startsWith('/admin/students'))return{items:[student],total:1,page:1,limit:100};
      if(path.startsWith('/admin/honor-student-profiles/')&&method==='GET')throw new Error('404 route unavailable');
      return undefined;
    });
    mocks.fetchBlobUrl.mockRejectedValue(new Error('no photo'));
    mocks.loadHonorImage.mockResolvedValue({});
    mocks.renderHonorCanvas.mockResolvedValue(undefined);
  });

  it('uses the shared template manager and refreshes templates when returning to the studio',async()=>{
    renderStudio();
    await waitFor(()=>expect(screen.getAllByRole('combobox')[0].querySelectorAll('option').length).toBeGreaterThan(1));
    expect(screen.getByRole('option',{name:/Draft template/})).toBeDisabled();
    expect(document.querySelector('a[href="/tuyen-duong/mau-vinh-danh"]')).not.toBeInTheDocument();
    await waitFor(()=>expect(screen.getByText(/23211TT3834/)).toBeInTheDocument());
    expect(screen.getByPlaceholderText(/MSSV/)).toBeInTheDocument();
    const templateFetches=()=>mocks.api.mock.calls.filter(([,path])=>path==='/admin/honor-templates?page=1&limit=100').length;
    const before=templateFetches();
    window.dispatchEvent(new Event('focus'));
    await waitFor(()=>expect(templateFetches()).toBeGreaterThan(before));
  });

  it('opens the PDF preview in a separate browser tab',async()=>{
    const viewer={opener:window,document:{title:'',body:{textContent:''}},location:{replace:vi.fn()},close:vi.fn()};
    const open=vi.spyOn(window,'open').mockReturnValue(viewer as unknown as Window);
    mocks.apiBlobUrl.mockResolvedValue('blob:honor-preview');
    renderStudio();
    const row=await screen.findByText(/23211TT3834/);
    fireEvent.click(row.closest('label')!.querySelector('input[type="checkbox"]')!);
    fireEvent.click(screen.getByRole('button',{name:'Xem PDF'}));
    await waitFor(()=>expect(viewer.location.replace).toHaveBeenCalledWith('blob:honor-preview'));
    expect(open).toHaveBeenCalledWith('about:blank','_blank');
    open.mockRestore();
  });
});

