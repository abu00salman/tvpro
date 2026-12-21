package app.tvpro.player;

import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;

final class Catalog {
    static final String API="https://api.tv-pro.app", ORIGIN="https://tv-pro.app";
    static final int LIMIT=64*1024*1024;
    String token;
    long expiry;
    record Item(String name,String group,String url,String kind) {}
    static String enc(String s) { try {return URLEncoder.encode(s,"UTF-8");} catch(Exception e){throw new IllegalStateException(e);} }
    static String source(String server,String user,String password) throws Exception {
        URI u=new URI(server.trim());
        if(u.getHost()==null||u.getUserInfo()!=null||!Arrays.asList("http","https").contains(u.getScheme())) throw new IOException("Invalid server");
        return u.getScheme()+"://"+u.getRawAuthority()+"/get.php?username="+enc(user)+"&password="+enc(password)+"&type=m3u_plus&output=ts";
    }
    static String read(HttpURLConnection c,int max) throws IOException {
        try {
            if(c.getResponseCode()/100!=2) throw new IOException("HTTP "+c.getResponseCode());
            try(InputStream in=c.getInputStream(); ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] b=new byte[8192]; int n;
                while((n=in.read(b))!=-1){if(out.size()+n>max) throw new IOException("Playlist too large");out.write(b,0,n);}
                return out.toString("UTF-8");
            }
        } finally {c.disconnect();}
    }
    static HttpURLConnection connect(String u,int timeout)throws Exception{
        HttpURLConnection c=(HttpURLConnection)new URL(u).openConnection();
        c.setConnectTimeout(15000);c.setReadTimeout(timeout);c.setInstanceFollowRedirects(false);
        return c;
    }
    JSONObject post(String p,JSONObject body,String bearer)throws Exception{
        HttpURLConnection c=connect(API+p,20000); c.setRequestMethod("POST");c.setDoOutput(true);
        c.setRequestProperty("Origin",ORIGIN);c.setRequestProperty("Content-Type","application/json");
        if(bearer!=null)c.setRequestProperty("Authorization","Bearer "+bearer);
        try(OutputStream out=c.getOutputStream()){out.write(body.toString().getBytes(StandardCharsets.UTF_8));}
        return new JSONObject(read(c,65536));
    }
    synchronized String ticket(String url,String kind)throws Exception{
        URI uri=new URI(url);if(uri.getHost()==null||uri.getUserInfo()!=null||!Arrays.asList("http","https").contains(uri.getScheme()))throw new IOException("Invalid source");
        for(int i=0;i<2;i++){
            if(token==null||System.currentTimeMillis()>expiry){
                JSONObject session=post("/session",new JSONObject(),null);
                token=session.getString("token");expiry=System.currentTimeMillis()+Math.max(0,session.getLong("expiresIn")-60)*1000;
            }
            try{
                String path=post("/ticket",new JSONObject().put("url",url).put("kind",kind),token).getString("path");
                if(!path.matches("/stream/[A-Za-z0-9_-]{32}"))throw new IOException("Invalid ticket");
                return API+path;
            } catch(IOException e){if(i==0&&"HTTP 401".equals(e.getMessage())){token=null;continue;}throw e;}
        }
        throw new IOException("Session expired");
    }
    String download(String url)throws Exception{
        if(url.startsWith("https://")){try{return read(connect(url,120000),LIMIT);}catch(Exception ignored){}}
        return read(connect(ticket(url,"catalog"),120000),LIMIT);
    }
    static String attr(String line,String key){
        Matcher m=Pattern.compile("(?:^|\\s)"+key+"=\"([^\"]*)\"",Pattern.CASE_INSENSITIVE).matcher(line);
        return m.find()?m.group(1):"";
    }
    static List<Item> parse(String raw,String base)throws Exception{
        if(!raw.trim().replace("\uFEFF","").startsWith("#EXTM3U")||raw.contains("#EXT-X-TARGETDURATION"))throw new IOException("Invalid IPTV playlist");
        List<Item> out=new ArrayList<>();String name=null,group="";
        for(String row:raw.split("\\r?\\n")){
            String line=row.trim();if(line.startsWith("#EXTINF:")){
                boolean quoted=false;int i=0;for(;i<line.length();i++){char ch=line.charAt(i);if(ch=='"')quoted=!quoted;if(ch==','&&!quoted)break;}
                name=i<line.length()?line.substring(i+1).trim():"";group=attr(line,"group-title");
            }else if(name!=null&&!line.isEmpty()&&!line.startsWith("#")){
                try{
                    URI u=new URI(base).resolve(line);String p=u.getPath().toLowerCase(Locale.ROOT);
                    if(u.getUserInfo()==null&&u.getHost()!=null&&Arrays.asList("http","https").contains(u.getScheme())){
                        String kind=p.contains("/series/")||name.matches("(?i).*S[0-9]{1,2}E[0-9]{1,3}.*")?"series":p.contains("/movie/")||p.matches(".*\\.(mp4|mkv|avi|mov|m4v)$")?"movie":"live";
                        out.add(new Item(name.isEmpty()?"Untitled":name,group,u.toString(),kind));
                    }
                }catch(Exception ignored){} name=null;
            }
        }
        if(out.isEmpty())throw new IOException("No streams in playlist");return out;
    }
}
