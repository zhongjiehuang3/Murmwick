package com.murmwick;
import java.sql.*;
import java.util.*;
/** Operator-only migration; no credentials in arguments. */
public final class KeyringMigration {
 public static void main(String[] args)throws Exception{
  Properties p=AccountServlet.config();byte[] vault=Base64.getDecoder().decode(p.getProperty("vault.key"));
  try(Connection c=AccountServlet.db(p)){
   List<Long> users=new ArrayList<>();
   String sql="SELECT DISTINCT user_id FROM provider_keys WHERE provider=?"+(args.length==1?" AND user_id=?":"");
   try(PreparedStatement q=c.prepareStatement(sql)){
    q.setString(1,Catalog.OPEN_PROVIDER);
    if(args.length==1)q.setLong(2,Long.parseLong(args[0]));
    try(ResultSet r=q.executeQuery()){while(r.next())users.add(r.getLong(1));}
   }
   c.setAutoCommit(false);try{for(long user:users)Keyring.migrate(c,vault,user);c.commit();}catch(Exception e){c.rollback();throw e;}System.out.println("Migrated accounts: "+users.size());
  }
 }
}
